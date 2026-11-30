#pragma once
#include <juce_audio_processors/juce_audio_processors.h>

namespace ae
{
class BridgeProcessor;

// Small window inside the DAW: link status and the chain. The chain is built from the app.
class BridgeEditor : public juce::AudioProcessorEditor, private juce::Timer
{
public:
    explicit BridgeEditor (BridgeProcessor&);
    ~BridgeEditor() override;
    void paint (juce::Graphics&) override;
    void resized() override;

private:
    void timerCallback() override;
    void rebuild();

    BridgeProcessor& bridge;
    juce::String lastKey;
    juce::OwnedArray<juce::Component> rows;
};
} // namespace ae
