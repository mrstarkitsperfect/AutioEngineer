#include "BridgeProcessor.h"
#include "BridgeEditor.h"

namespace ae
{
using namespace juce;

namespace
{
constexpr int maxChannels = 32;

DynamicObject* obj() { return new DynamicObject(); }

// A hosted plugin's own window.
class PluginWindow : public DocumentWindow
{
public:
    PluginWindow (AudioProcessorEditor* editor, const String& title, std::function<void()> onClose)
        : DocumentWindow (title, Colour (0xff15161c), DocumentWindow::closeButton | DocumentWindow::minimiseButton),
          closed (std::move (onClose))
    {
        setUsingNativeTitleBar (true);
        setContentOwned (editor, true);
        setResizable (editor->isResizable(), false);
        setAlwaysOnTop (true);
        centreWithSize (getWidth(), getHeight());
        setVisible (true);
    }

    void closeButtonPressed() override
    {
        if (closed) MessageManager::callAsync (closed); // the owner deletes us
    }

private:
    std::function<void()> closed;
};
} // namespace

BridgeProcessor::BridgeProcessor()
    : AudioProcessor (BusesProperties()
                          .withInput ("Input", AudioChannelSet::stereo(), true)
                          .withOutput ("Output", AudioChannelSet::stereo(), true)),
      instance (Uuid().toDashedString())
{
    addDefaultFormatsToManager (formats);

    WeakReference<BridgeProcessor> weak (this);
    link.onMessage = [weak] (const var& msg) {
        MessageManager::callAsync ([weak, msg] {
            if (auto* self = weak.get()) self->handle (msg);
        });
    };
    link.onConnected = [weak] {
        MessageManager::callAsync ([weak] {
            if (auto* self = weak.get()) self->link.send (self->helloJson());
        });
    };
    // Plugin scanners (FL's Plugin Manager, DAW verify passes) create and drop an instance
    // within moments. Only open the link once a host has kept us for a little while, so a
    // scan never starts a network thread inside the scanner.
    startTimer (2000);
}

void BridgeProcessor::timerCallback()
{
    stopTimer();
    link.start();
}

BridgeProcessor::~BridgeProcessor()
{
    stopTimer();
    sender.stopThread (2000);
    link.onMessage = nullptr;
    link.onConnected = nullptr;
    link.stop();
    windows.clear();
    const ScopedLock sl (chainLock);
    chain.clear();
}

// ---- audio -----------------------------------------------------------------------

bool BridgeProcessor::isBusesLayoutSupported (const BusesLayout& layouts) const
{
    const auto in = layouts.getMainInputChannelSet();
    const auto out = layouts.getMainOutputChannelSet();
    return in == out && (out == AudioChannelSet::mono() || out == AudioChannelSet::stereo());
}

void BridgeProcessor::prepareToPlay (double sampleRate, int samplesPerBlock)
{
    rate = sampleRate;
    eq.prepare (sampleRate);
    block = samplesPerBlock;
    scratch.setSize (maxChannels, jmax (samplesPerBlock, 4096));
    const ScopedLock sl (chainLock);
    for (auto& s : chain)
    {
        s->plugin->setRateAndBufferSizeDetails (rate, block);
        s->plugin->prepareToPlay (rate, block);
    }
    prepared = true;
}

void BridgeProcessor::releaseResources()
{
    const ScopedLock sl (chainLock);
    for (auto& s : chain) s->plugin->releaseResources();
    prepared = false;
}

void BridgeProcessor::processBlock (AudioBuffer<float>& buffer, MidiBuffer& midi)
{
    ScopedNoDenormals noDenormals;
    micTap.push (buffer);
    runChain (buffer, midi);
    eq.process (buffer);
    outTap.push (buffer);
}

void BridgeProcessor::runChain (AudioBuffer<float>& buffer, MidiBuffer& midi)
{
    const ScopedTryLock sl (chainLock);
    if (! sl.isLocked()) return; // the chain is being changed: pass the audio through dry

    const int numCh = buffer.getNumChannels();
    const int n = buffer.getNumSamples();
    if (numCh == 0 || n == 0) return;
    if (scratch.getNumSamples() < n) return; // never allocate on the audio thread

    MidiBuffer empty;
    for (auto& s : chain)
    {
        if (s->bypass.load()) continue;
        auto& p = *s->plugin;
        const int pin = jmin (maxChannels, p.getTotalNumInputChannels());
        const int pout = jmin (maxChannels, p.getTotalNumOutputChannels());
        const int used = jmax (pin, pout, 1);

        AudioBuffer<float> work (scratch.getArrayOfWritePointers(), used, n);
        for (int ch = 0; ch < used; ++ch)
        {
            if (ch < pin) work.copyFrom (ch, 0, buffer, jmin (ch, numCh - 1), 0, n);
            else work.clear (ch, 0, n);
        }
        empty.clear();
        p.processBlock (work, empty);
        if (pout == 0) continue;
        for (int ch = 0; ch < numCh; ++ch)
            buffer.copyFrom (ch, 0, work, jmin (ch, pout - 1), 0, n);
    }
    midi.clear();
}

double BridgeProcessor::getTailLengthSeconds() const
{
    double tail = 0.0;
    for (auto& s : chain) tail = jmax (tail, s->plugin->getTailLengthSeconds());
    return tail;
}

// ---- chain -----------------------------------------------------------------------

Slot* BridgeProcessor::find (const String& id)
{
    for (auto& s : chain)
        if (s->id == id) return s.get();
    return nullptr;
}

std::unique_ptr<AudioPluginInstance> BridgeProcessor::load (const PluginDescription& desc, String& error)
{
    auto plugin = formats.createPluginInstance (desc, rate, block, error);
    if (plugin == nullptr) return nullptr;
    BusesLayout stereo;
    stereo.inputBuses.add (AudioChannelSet::stereo());
    stereo.outputBuses.add (AudioChannelSet::stereo());
    if (plugin->getBusCount (true) == 0 || ! plugin->setBusesLayout (stereo)) plugin->enableAllBuses();
    plugin->setRateAndBufferSizeDetails (rate, block);
    if (prepared) plugin->prepareToPlay (rate, block);
    return plugin;
}

String BridgeProcessor::addPlugin (const String& path, int index, String& newId)
{
    const File file (path);
    if (! file.exists()) return "Plugin not found: " + path;
    AudioPluginFormat* fmt = nullptr;
    for (auto* f : formats.getFormats())
        if (f->fileMightContainThisPluginType (path)) fmt = f;
    if (fmt == nullptr) return "The Bridge can load VST3 plugins only.";

    OwnedArray<PluginDescription> types;
    fmt->findAllTypesForFile (types, path);
    if (types.isEmpty()) return "That file doesn't describe a plugin the Bridge can load.";

    String error;
    auto plugin = load (*types.getFirst(), error);
    if (plugin == nullptr) return error.isNotEmpty() ? error : String ("The plugin refused to load.");

    auto slot = std::make_unique<Slot>();
    slot->id = Uuid().toDashedString().substring (0, 8);
    slot->desc = *types.getFirst();
    slot->plugin = std::move (plugin);
    slot->path = path;
    newId = slot->id;
    {
        const ScopedLock sl (chainLock);
        const auto at = (index < 0 || index > (int) chain.size()) ? chain.size() : (size_t) index;
        chain.insert (chain.begin() + (std::ptrdiff_t) at, std::move (slot));
    }
    chainChanged();
    return {};
}

String BridgeProcessor::removePlugin (const String& id)
{
    closeWindow (id);
    std::unique_ptr<Slot> gone;
    {
        const ScopedLock sl (chainLock);
        for (auto it = chain.begin(); it != chain.end(); ++it)
            if ((*it)->id == id)
            {
                gone = std::move (*it);
                chain.erase (it);
                break;
            }
    }
    if (gone == nullptr) return "No plugin with that id in the chain.";
    gone->plugin->releaseResources();
    gone.reset(); // unload outside the lock
    chainChanged();
    return {};
}

String BridgeProcessor::movePlugin (const String& id, int to)
{
    {
        const ScopedLock sl (chainLock);
        auto it = std::find_if (chain.begin(), chain.end(), [&] (auto& s) { return s->id == id; });
        if (it == chain.end()) return "No plugin with that id in the chain.";
        auto slot = std::move (*it);
        chain.erase (it);
        const auto at = (size_t) jlimit (0, (int) chain.size(), to);
        chain.insert (chain.begin() + (std::ptrdiff_t) at, std::move (slot));
    }
    chainChanged();
    return {};
}

String BridgeProcessor::setBypass (const String& id, bool on)
{
    auto* s = find (id);
    if (s == nullptr) return "No plugin with that id in the chain.";
    s->bypass = on;
    chainChanged();
    return {};
}

String BridgeProcessor::setParam (const String& id, int index, float value)
{
    auto* s = find (id);
    if (s == nullptr) return "No plugin with that id in the chain.";
    const auto& params = s->plugin->getParameters();
    if (! isPositiveAndBelow (index, params.size())) return "No parameter " + String (index) + ".";
    params[index]->setValueNotifyingHost (jlimit (0.0f, 1.0f, value));
    return {};
}

var BridgeProcessor::paramsOf (const String& id, String& error)
{
    auto* s = find (id);
    if (s == nullptr)
    {
        error = "No plugin with that id in the chain.";
        return {};
    }
    Array<var> out;
    const auto& params = s->plugin->getParameters();
    for (int i = 0; i < params.size() && i < 1024; ++i)
    {
        auto* o = obj();
        o->setProperty ("index", i);
        o->setProperty ("name", params[i]->getName (64));
        o->setProperty ("value", params[i]->getValue());
        o->setProperty ("text", params[i]->getCurrentValueAsText());
        o->setProperty ("label", params[i]->getLabel());
        o->setProperty ("default", params[i]->getDefaultValue());
        o->setProperty ("steps", params[i]->getNumSteps());
        out.add (var (o));
    }
    return out;
}

var BridgeProcessor::textAt (const String& id, int index, const var& values, String& error)
{
    Array<var> out;
    auto* s = find (id);
    if (s == nullptr) error = "No plugin with that id in the chain.";
    else if (! isPositiveAndBelow (index, s->plugin->getParameters().size())) error = "No parameter " + String (index) + ".";
    else if (auto* list = values.getArray())
        for (int i = 0; i < jmin (64, list->size()); ++i)
            out.add (s->plugin->getParameters()[index]->getText (jlimit (0.0f, 1.0f, (float) (double) list->getReference (i)), 64));
    return out;
}

void BridgeProcessor::closeWindow (const String& id)
{
    windows.erase (id);
}

String BridgeProcessor::showEditor (const String& id, bool show)
{
    auto* s = find (id);
    if (s == nullptr) return "No plugin with that id in the chain.";
    if (! show)
    {
        closeWindow (id);
        return {};
    }
    if (auto it = windows.find (id); it != windows.end())
    {
        it->second->toFront (true);
        return {};
    }
    if (! s->plugin->hasEditor()) return "This plugin has no window.";
    auto* editor = s->plugin->createEditorIfNeeded();
    if (editor == nullptr) return "The plugin didn't open its window.";
    WeakReference<BridgeProcessor> weak (this);
    windows[id] = std::make_unique<PluginWindow> (editor, s->desc.name + " (AutioEngineer)", [weak, id] {
        if (auto* self = weak.get()) self->closeWindow (id);
    });
    return {};
}

void BridgeProcessor::updateLatency()
{
    int total = 0;
    for (auto& s : chain)
        if (! s->bypass.load()) total += s->plugin->getLatencySamples();
    if (total != getLatencySamples()) setLatencySamples (total);
}

void BridgeProcessor::chainChanged()
{
    updateLatency();
    updateHostDisplay (ChangeDetails().withNonParameterStateChanged (true));
    auto* o = obj();
    o->setProperty ("t", "chain");
    o->setProperty ("id", instance);
    o->setProperty ("chain", chainJson());
    link.send (var (o));
    if (onChainChanged) onChainChanged();
}

String BridgeProcessor::setEq (int band, float db, float hz)
{
    if (! isPositiveAndBelow (band, Eq::bands)) return "The Bridge's EQ has no such band.";
    eq.band[band].db = jlimit (-18.0f, 18.0f, db);
    if (hz > 0.0f) eq.band[band].hz = jlimit (20.0f, 20000.0f, hz);
    updateHostDisplay (ChangeDetails().withNonParameterStateChanged (true));
    return {};
}

var BridgeProcessor::eqJson() const
{
    Array<var> out;
    for (auto& b : eq.band)
    {
        auto* o = obj();
        o->setProperty ("db", b.db.load());
        o->setProperty ("hz", b.hz.load());
        out.add (var (o));
    }
    return out;
}

String BridgeProcessor::listen (const String& point, bool on, int targetRate)
{
    if (point != "in" && point != "out") return "Listen where?";
    (point == "in" ? micTap : outTap).set (on, jmax (0, targetRate));
    if (on && ! sender.isThreadRunning()) sender.startThread();
    return {};
}

var BridgeProcessor::chainJson()
{
    Array<var> out;
    for (auto& s : chain)
    {
        auto* o = obj();
        o->setProperty ("slot", s->id);
        o->setProperty ("name", s->desc.name);
        o->setProperty ("vendor", s->desc.manufacturerName);
        o->setProperty ("path", s->path);
        o->setProperty ("bypass", s->bypass.load());
        o->setProperty ("latency", s->plugin->getLatencySamples());
        o->setProperty ("hasEditor", s->plugin->hasEditor());
        o->setProperty ("open", windows.count (s->id) > 0);
        o->setProperty ("params", s->plugin->getParameters().size());
        out.add (var (o));
    }
    return out;
}

var BridgeProcessor::helloJson()
{
    auto* o = obj();
    o->setProperty ("t", "hello");
    o->setProperty ("id", instance);
    o->setProperty ("version", AE_VERSION);
    o->setProperty ("host", PluginHostType().getHostDescription());
    o->setProperty ("track", track);
    o->setProperty ("sampleRate", rate);
    o->setProperty ("latency", getLatencySamples());
    o->setProperty ("chain", chainJson());
    o->setProperty ("eq", eqJson());
    o->setProperty ("hears", true);
    return var (o);
}

String BridgeProcessor::trackName() const { return track; }

void BridgeProcessor::updateTrackProperties (const TrackProperties& props)
{
    track = props.name.value_or ("");
    link.send (helloJson());
    if (onChainChanged) onChainChanged();
}

// Orders from the app. Every order may carry "req"; the reply echoes it.
void BridgeProcessor::handle (const var& msg)
{
    const auto t = msg.getProperty ("t", "").toString();
    const auto slot = msg.getProperty ("slot", "").toString();
    auto* reply = obj();
    reply->setProperty ("t", "reply");
    reply->setProperty ("id", instance);
    reply->setProperty ("req", msg.getProperty ("req", var()));
    reply->setProperty ("to", t);
    String error;

    if (t == "hello" || t == "ping") { link.send (helloJson()); return; }
    else if (t == "add")
    {
        String newId;
        error = addPlugin (msg.getProperty ("path", "").toString(), (int) msg.getProperty ("index", -1), newId);
        reply->setProperty ("slot", newId);
    }
    else if (t == "remove") error = removePlugin (slot);
    else if (t == "move") error = movePlugin (slot, (int) msg.getProperty ("to", 0));
    else if (t == "bypass") error = setBypass (slot, (bool) msg.getProperty ("on", true));
    else if (t == "setParam") error = setParam (slot, (int) msg.getProperty ("index", -1), (float) (double) msg.getProperty ("value", 0.0));
    else if (t == "params") reply->setProperty ("params", paramsOf (slot, error));
    else if (t == "textAt") reply->setProperty ("texts", textAt (slot, (int) msg.getProperty ("index", -1), msg["values"], error));
    else if (t == "show") error = showEditor (slot, (bool) msg.getProperty ("on", true));
    else if (t == "listen") error = listen (msg.getProperty ("point", "in").toString(), (bool) msg.getProperty ("on", true), (int) msg.getProperty ("rate", 0));
    else if (t == "eq")
    {
        reply->setProperty ("prev", eqJson());
        error = setEq ((int) msg.getProperty ("band", -1), (float) (double) msg.getProperty ("db", 0.0), (float) (double) msg.getProperty ("hz", 0.0));
        reply->setProperty ("eq", eqJson());
    }
    else if (t == "getEq") reply->setProperty ("eq", eqJson());
    else if (t == "chain") reply->setProperty ("chain", chainJson());
    else error = "Unknown order: " + t;

    reply->setProperty ("ok", error.isEmpty());
    if (error.isNotEmpty()) reply->setProperty ("error", error);
    link.send (var (reply));
}

// ---- state (saved in the DAW project) -------------------------------------------

void BridgeProcessor::getStateInformation (MemoryBlock& dest)
{
    XmlElement root ("AutioEngineerBridge");
    root.setAttribute ("version", AE_VERSION);
    root.setAttribute ("instance", instance);
    {
        for (int b = 0; b < Eq::bands; ++b)
        {
            root.setAttribute ("eqDb" + String (b), eq.band[b].db.load());
            root.setAttribute ("eqHz" + String (b), eq.band[b].hz.load());
        }
        const ScopedLock sl (chainLock);
        for (auto& s : chain)
        {
            auto* e = root.createNewChildElement ("Slot");
            e->setAttribute ("id", s->id);
            e->setAttribute ("bypass", s->bypass.load());
            e->setAttribute ("path", s->path);
            e->addChildElement (s->desc.createXml().release());
            MemoryBlock state;
            s->plugin->getStateInformation (state);
            e->createNewChildElement ("State")->addTextElement (state.toBase64Encoding());
        }
    }
    copyXmlToBinary (root, dest);
}

void BridgeProcessor::setStateInformation (const void* data, int size)
{
    auto xml = getXmlFromBinary (data, size);
    if (xml == nullptr || ! xml->hasTagName ("AutioEngineerBridge")) return;
    auto copy = std::make_shared<XmlElement> (*xml);
    WeakReference<BridgeProcessor> weak (this);
    auto restore = [weak, copy] {
        auto* self = weak.get();
        if (self == nullptr) return;
        self->windows.clear();
        {
            const ScopedLock sl (self->chainLock);
            self->chain.clear();
        }
        for (int b = 0; b < Eq::bands; ++b)
        {
            self->eq.band[b].db = (float) copy->getDoubleAttribute ("eqDb" + String (b), 0.0);
            self->eq.band[b].hz = (float) copy->getDoubleAttribute ("eqHz" + String (b), self->eq.band[b].hz.load());
        }
        self->instance = copy->getStringAttribute ("instance", self->instance);
        for (auto* e : copy->getChildWithTagNameIterator ("Slot"))
        {
            PluginDescription desc;
            if (auto* d = e->getChildByName ("PLUGIN")) desc.loadFromXml (*d);
            String error;
            auto plugin = self->load (desc, error);
            if (plugin == nullptr) continue; // missing on this computer: skip it, keep the rest
            MemoryBlock state;
            if (auto* st = e->getChildByName ("State")) state.fromBase64Encoding (st->getAllSubText());
            if (state.getSize() > 0) plugin->setStateInformation (state.getData(), (int) state.getSize());
            auto slot = std::make_unique<Slot>();
            slot->id = e->getStringAttribute ("id", Uuid().toDashedString().substring (0, 8));
            slot->desc = desc;
            slot->plugin = std::move (plugin);
            slot->bypass = e->getBoolAttribute ("bypass");
            slot->path = e->getStringAttribute ("path");
            const ScopedLock sl (self->chainLock);
            self->chain.push_back (std::move (slot));
        }
        self->chainChanged();
    };
    if (MessageManager::getInstance()->isThisTheMessageThread()) restore();
    else MessageManager::callAsync (restore);
}

AudioProcessorEditor* BridgeProcessor::createEditor() { return new BridgeEditor (*this); }
} // namespace ae

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter() { return new ae::BridgeProcessor(); }
