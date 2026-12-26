#pragma once
// AutioEngineer Bridge: a VST3 effect that sits on a DAW insert (the vocal track) and
// hosts a chain of VST3 plugins. The AutioEngineer app builds and steers the chain over
// AppLink. The DAW still does all the recording; the Bridge is just the insert's FX.

#include <juce_audio_processors/juce_audio_processors.h>
#include <juce_audio_utils/juce_audio_utils.h>
#include "AppLink.h"
#include "Eq.h"
#include "Tap.h"

namespace ae
{
struct Slot
{
    juce::String id;
    juce::PluginDescription desc;
    std::unique_ptr<juce::AudioPluginInstance> plugin;
    std::atomic<bool> bypass { false };
    juce::String path;
};

class BridgeProcessor : public juce::AudioProcessor,
                        private juce::Timer
{
public:
    BridgeProcessor();
    ~BridgeProcessor() override;

    // AudioProcessor
    void prepareToPlay (double sampleRate, int samplesPerBlock) override;
    void releaseResources() override;
    bool isBusesLayoutSupported (const BusesLayout&) const override;
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;
    using AudioProcessor::processBlock;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }

    const juce::String getName() const override { return "AutioEngineer Bridge"; }
    bool acceptsMidi() const override { return false; }
    bool producesMidi() const override { return false; }
    double getTailLengthSeconds() const override;

    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return {}; }
    void changeProgramName (int, const juce::String&) override {}

    void getStateInformation (juce::MemoryBlock&) override;
    void setStateInformation (const void*, int) override;
    void updateTrackProperties (const TrackProperties&) override;

    // Chain operations: message thread only. Each returns an error, or empty when it worked.
    juce::String addPlugin (const juce::String& path, int index, juce::String& newId);
    juce::String removePlugin (const juce::String& id);
    juce::String movePlugin (const juce::String& id, int to);
    juce::String setBypass (const juce::String& id, bool on);
    juce::String setParam (const juce::String& id, int index, float value);
    juce::String showEditor (const juce::String& id, bool show);
    juce::var paramsOf (const juce::String& id, juce::String& error);

    // What a control would show at each of these positions, without moving it.
    juce::var textAt (const juce::String& id, int index, const juce::var& values, juce::String& error);

    juce::String setEq (int band, float db, float hz);
    juce::var eqJson() const;
    juce::String listen (const juce::String& point, bool on, int rate);

    juce::var chainJson();
    juce::var helloJson();
    juce::String trackName() const;
    bool linked() const { return link.isConnected(); }
    juce::String instanceId() const { return instance; }

    std::function<void()> onChainChanged; // the editor listens (message thread)

private:
    void runChain (juce::AudioBuffer<float>&, juce::MidiBuffer&);
    void timerCallback() override;        // starts the link once the host keeps us
    void handle (const juce::var& msg);   // message thread
    void chainChanged();
    void updateLatency();
    Slot* find (const juce::String& id);
    std::unique_ptr<juce::AudioPluginInstance> load (const juce::PluginDescription&, juce::String& error);
    void closeWindow (const juce::String& id);

    juce::AudioPluginFormatManager formats;
    juce::CriticalSection chainLock; // audio thread only try-locks it
    std::vector<std::unique_ptr<Slot>> chain;
    juce::AudioBuffer<float> scratch;
    double rate = 48000.0;
    int block = 512;
    bool prepared = false;

    juce::String instance;
    juce::String track;
    AppLink link;
    Eq eq;
    Tap micTap { "in" };
    Tap outTap { "out" };

    // Sends what the taps caught, away from both the audio and the message thread.
    struct Sender : juce::Thread
    {
        explicit Sender (BridgeProcessor& b) : Thread ("AutioEngineer ears"), owner (b) {}
        void run() override
        {
            while (! threadShouldExit())
            {
                owner.micTap.drain (owner.link, owner.instance, owner.rate);
                owner.outTap.drain (owner.link, owner.instance, owner.rate);
                wait (50);
            }
        }
        BridgeProcessor& owner;
    };
    Sender sender { *this };
    std::map<juce::String, std::unique_ptr<juce::DocumentWindow>> windows;

    JUCE_DECLARE_WEAK_REFERENCEABLE (BridgeProcessor)
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (BridgeProcessor)
};
} // namespace ae
