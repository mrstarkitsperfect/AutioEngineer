// A tiny gain plugin for tests. AE_TEST_CRASH builds a copy that crashes in prepareToPlay.
#include <juce_audio_processors/juce_audio_processors.h>
#include <csignal>

class TestPlugin : public juce::AudioProcessor
{
public:
    TestPlugin() : AudioProcessor (BusesProperties().withInput ("In", juce::AudioChannelSet::stereo()).withOutput ("Out", juce::AudioChannelSet::stereo()))
    {
        addParameter (gain = new juce::AudioParameterFloat (juce::ParameterID { "gain", 1 }, "Gain", 0.0f, 1.0f, 0.5f));
    }
    void prepareToPlay (double, int) override
    {
#if AE_TEST_CRASH
        std::raise (SIGSEGV);
#endif
    }
    void releaseResources() override {}
    void processBlock (juce::AudioBuffer<float>& b, juce::MidiBuffer&) override { b.applyGain (gain->get()); }
    juce::AudioProcessorEditor* createEditor() override { return nullptr; }
    bool hasEditor() const override { return false; }
    const juce::String getName() const override { return "AE Test"; }
    bool acceptsMidi() const override { return false; }
    bool producesMidi() const override { return false; }
    double getTailLengthSeconds() const override { return 0; }
    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return {}; }
    void changeProgramName (int, const juce::String&) override {}
    void getStateInformation (juce::MemoryBlock& m) override { m.append (&gainValue, sizeof (gainValue)); }
    void setStateInformation (const void*, int) override {}

private:
    juce::AudioParameterFloat* gain;
    float gainValue = 0.5f;
};

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter() { return new TestPlugin(); }
