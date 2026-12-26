// AETestLoader: loads ONE plugin in this process, runs audio through it and prints
// a JSON report on stdout. The AutioEngineer app runs one of these per plugin, so a
// plugin that crashes takes down only this little process ("Crashed in test").
//
//   AETestLoader <plugin path> [--blocks N] [--serve SECONDS]
//   AETestLoader --version
//
// While it works it prints "stage:<name>" lines on stderr. If the process dies, the
// last stage tells the app where the plugin crashed (load, prepare, process, ...).

#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_audio_utils/juce_audio_utils.h>
#include <cmath>
#include <iostream>
#include <thread>

#if JUCE_WINDOWS
 #include <windows.h>
#endif

using namespace juce;

namespace
{
void stage (const char* name)
{
    std::cerr << "stage:" << name << std::endl;
}

String formatForFile (const File& f)
{
    const auto ext = f.getFileExtension().toLowerCase();
    if (ext == ".vst3") return "VST3";
    if (ext == ".component") return "AudioUnit";
    if (ext == ".dll" || ext == ".so") return "VST";
    if (ext == ".clap") return "CLAP";
    return {};
}

var fail (const String& stageName, const String& why)
{
    auto* obj = new DynamicObject();
    obj->setProperty ("ok", false);
    obj->setProperty ("stage", stageName);
    obj->setProperty ("error", why);
    return var (obj);
}

var paramsOf (AudioPluginInstance& p, int limit)
{
    Array<var> out;
    const auto& params = p.getParameters();
    for (int i = 0; i < params.size() && i < limit; ++i)
    {
        auto* param = params[i];
        auto* o = new DynamicObject();
        o->setProperty ("index", i);
        o->setProperty ("name", param->getName (64));
        o->setProperty ("label", param->getLabel());
        o->setProperty ("default", param->getDefaultValue());
        o->setProperty ("value", param->getValue());
        o->setProperty ("text", param->getCurrentValueAsText());
        o->setProperty ("steps", param->getNumSteps());
        o->setProperty ("automatable", param->isAutomatable());
        out.add (var (o));
    }
    return out;
}

var test (const File& file, int blocks, int serveSeconds)
{
    const auto format = formatForFile (file);
    if (format.isEmpty()) return fail ("find", "Not a plugin file AutioEngineer can load.");
    if (format == "VST") return fail ("find", "VST2 plugin. The Bridge loads VST3 only, so this one works through your DAW.");
    if (format == "CLAP") return fail ("find", "CLAP plugin. The Bridge loads VST3 only, so this one works through your DAW.");

    AudioPluginFormatManager formats;
    addDefaultFormatsToManager (formats);

    AudioPluginFormat* fmt = nullptr;
    for (auto* f : formats.getFormats())
        if (f->getName() == format) fmt = f;
    if (fmt == nullptr) return fail ("find", format + " plugins can't be loaded on this system.");

    stage ("describe");
    OwnedArray<PluginDescription> types;
    fmt->findAllTypesForFile (types, file.getFullPathName());
    if (types.isEmpty()) return fail ("describe", "The plugin file didn't describe any plugins. It may be 32-bit, damaged or need its installer run again.");

    const auto& desc = *types.getFirst();
    const double sampleRate = 48000.0;
    const int blockSize = 512;

    stage ("load");
    const auto started = Time::getMillisecondCounterHiRes();
    String error;
    auto instance = formats.createPluginInstance (desc, sampleRate, blockSize, error);
    if (instance == nullptr) return fail ("load", error.isNotEmpty() ? error : String ("The plugin refused to load."));
    const auto loadMs = Time::getMillisecondCounterHiRes() - started;

    stage ("layout");
    // Vocal chains are stereo; fall back to whatever the plugin prefers.
    AudioProcessor::BusesLayout stereo;
    stereo.inputBuses.add (AudioChannelSet::stereo());
    stereo.outputBuses.add (AudioChannelSet::stereo());
    const bool stereoOk = instance->getBusCount (true) > 0 && instance->setBusesLayout (stereo);
    if (! stereoOk) instance->enableAllBuses();

    stage ("prepare");
    instance->setRateAndBufferSizeDetails (sampleRate, blockSize);
    instance->prepareToPlay (sampleRate, blockSize);

    stage ("process");
    const int channels = jmax (2, instance->getTotalNumInputChannels(), instance->getTotalNumOutputChannels());
    AudioBuffer<float> buffer (channels, blockSize);
    MidiBuffer midi;
    Random rng (1234);
    bool badSamples = false;
    float peak = 0.0f;
    const auto processStart = Time::getMillisecondCounterHiRes();
    for (int b = 0; b < blocks; ++b)
    {
        for (int ch = 0; ch < channels; ++ch)
            for (int i = 0; i < blockSize; ++i)
                buffer.setSample (ch, i, ch < instance->getTotalNumInputChannels() ? (rng.nextFloat() * 2.0f - 1.0f) * 0.1f : 0.0f);
        midi.clear();
        if (instance->acceptsMidi() && b == 0) midi.addEvent (MidiMessage::noteOn (1, 60, (uint8) 100), 0);
        if (instance->acceptsMidi() && b == blocks / 2) midi.addEvent (MidiMessage::noteOff (1, 60), 0);
        instance->processBlock (buffer, midi);
        for (int ch = 0; ch < instance->getTotalNumOutputChannels() && ch < channels; ++ch)
            for (int i = 0; i < blockSize; ++i)
            {
                const auto s = buffer.getSample (ch, i);
                if (! std::isfinite (s)) badSamples = true;
                else peak = jmax (peak, std::abs (s));
            }
    }
    const auto processMs = Time::getMillisecondCounterHiRes() - processStart;

    if (serveSeconds > 0)
    {
        // Keep the plugin running like a DAW would (audio on its own thread, the message
        // loop on this one). Used by the tests to talk to the Bridge plugin.
        stage ("serve");
        std::atomic<bool> stop { false };
        std::thread audio ([&] {
            AudioBuffer<float> b (channels, blockSize);
            MidiBuffer m;
            double phase = 0.0;
            while (! stop.load())
            {
                // A quiet 1 kHz tone, so what the plugin hears and does to it can be checked.
                for (int i = 0; i < blockSize; ++i, phase += MathConstants<double>::twoPi * 1000.0 / sampleRate)
                    for (int ch = 0; ch < channels; ++ch)
                        b.setSample (ch, i, 0.1f * (float) std::sin (phase));
                instance->processBlock (b, m);
                Thread::sleep (10);
            }
        });
        MessageManager::getInstance()->runDispatchLoopUntil (serveSeconds * 1000);
        stop = true;
        audio.join();
    }
    const auto audioMs = blocks * blockSize / sampleRate * 1000.0;

    stage ("state");
    MemoryBlock state;
    instance->getStateInformation (state);
    instance->setStateInformation (state.getData(), (int) state.getSize());

    stage ("release");
    instance->releaseResources();

    auto* obj = new DynamicObject();
    obj->setProperty ("ok", ! badSamples);
    obj->setProperty ("stage", "done");
    if (badSamples) obj->setProperty ("error", "The plugin produced broken audio (NaN or infinite samples).");
    obj->setProperty ("name", desc.name);
    obj->setProperty ("vendor", desc.manufacturerName);
    obj->setProperty ("version", desc.version);
    obj->setProperty ("format", desc.pluginFormatName);
    obj->setProperty ("category", desc.category);
    obj->setProperty ("uid", desc.createIdentifierString());
    obj->setProperty ("isInstrument", desc.isInstrument);
    obj->setProperty ("inputs", instance->getTotalNumInputChannels());
    obj->setProperty ("outputs", instance->getTotalNumOutputChannels());
    obj->setProperty ("stereo", stereoOk);
    obj->setProperty ("latency", instance->getLatencySamples());
    obj->setProperty ("tail", instance->getTailLengthSeconds());
    obj->setProperty ("hasEditor", instance->hasEditor());
    obj->setProperty ("paramCount", instance->getParameters().size());
    obj->setProperty ("params", paramsOf (*instance, 512));
    obj->setProperty ("programs", instance->getNumPrograms());
    obj->setProperty ("stateBytes", (int) state.getSize());
    obj->setProperty ("loadMs", roundToInt (loadMs));
    obj->setProperty ("cpu", audioMs > 0 ? processMs / audioMs : 0.0); // 1.0 = uses all of real time
    obj->setProperty ("peak", peak);
    obj->setProperty ("plugins", types.size());

    stage ("unload");
    instance.reset();
    return var (obj);
}
} // namespace

int main (int argc, char* argv[])
{
#if JUCE_WINDOWS
    // A crashing plugin must not pop up a Windows error box; just end the process.
    SetErrorMode (SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
#endif
    if (argc < 2)
    {
        std::cerr << "usage: AETestLoader <plugin path> [--blocks N]" << std::endl;
        return 64;
    }
    const auto first = String::fromUTF8 (argv[1]);
    if (first == "--version")
    {
        std::cout << "{\"version\":\"" << AE_VERSION << "\"}" << std::endl;
        return 0;
    }
    int blocks = 200;
    int serve = 0;
    for (int i = 2; i + 1 < argc; ++i)
    {
        if (String (argv[i]) == "--blocks") blocks = jlimit (1, 100000, String (argv[i + 1]).getIntValue());
        if (String (argv[i]) == "--serve") serve = jlimit (0, 3600, String (argv[i + 1]).getIntValue());
    }

    ScopedJuceInitialiser_GUI juce; // many plugins need a message thread, even without a window
    stage ("start");
    const auto result = test (File (first), blocks, serve);
    std::cout << JSON::toString (result, true) << std::endl;
    stage ("exit");
    return result.getProperty ("ok", false) ? 0 : 2;
}
