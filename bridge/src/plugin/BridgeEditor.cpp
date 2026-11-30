#include "BridgeEditor.h"
#include "BridgeProcessor.h"

namespace ae
{
using namespace juce;

namespace
{
const Colour bg (0xff0f1014), card (0xff1a1c23), text (0xffeef0f5), muted (0xff8a90a0), accent (0xffa78bfa), warn (0xffffb547);

class SlotRow : public Component
{
public:
    SlotRow (BridgeProcessor& b, const var& s, int index) : bridge (b), slot (s["slot"].toString())
    {
        label = String (index + 1) + ". " + s["name"].toString();
        vendor = s["vendor"].toString();
        bypassed = (bool) s["bypass"];
        addAndMakeVisible (open);
        addAndMakeVisible (bypass);
        open.setButtonText ("Open");
        open.setEnabled ((bool) s["hasEditor"]);
        bypass.setButtonText (bypassed ? "Off" : "On");
        open.onClick = [this] { bridge.showEditor (slot, true); };
        bypass.onClick = [this] { bridge.setBypass (slot, ! bypassed); };
    }

    void paint (Graphics& g) override
    {
        g.setColour (card);
        g.fillRoundedRectangle (getLocalBounds().toFloat().reduced (0, 2), 8.0f);
        g.setColour (bypassed ? muted : text);
        g.setFont (FontOptions (15.0f, Font::bold));
        g.drawText (label, 12, 6, getWidth() - 140, 20, Justification::left, true);
        g.setColour (muted);
        g.setFont (FontOptions (12.0f));
        g.drawText (vendor, 12, 26, getWidth() - 140, 16, Justification::left, true);
    }

    void resized() override
    {
        bypass.setBounds (getWidth() - 124, 12, 50, 26);
        open.setBounds (getWidth() - 68, 12, 58, 26);
    }

private:
    BridgeProcessor& bridge;
    String slot, label, vendor;
    bool bypassed = false;
    TextButton open, bypass;
};
} // namespace

BridgeEditor::BridgeEditor (BridgeProcessor& p) : AudioProcessorEditor (p), bridge (p)
{
    setSize (420, 300);
    bridge.onChainChanged = [this] { rebuild(); };
    rebuild();
    startTimerHz (2);
}

BridgeEditor::~BridgeEditor() { bridge.onChainChanged = nullptr; }

void BridgeEditor::timerCallback()
{
    const auto key = String ((int) bridge.linked()) + bridge.trackName();
    if (key != lastKey)
    {
        lastKey = key;
        repaint();
    }
}

void BridgeEditor::rebuild()
{
    rows.clear();
    auto chain = bridge.chainJson();
    for (int i = 0; i < chain.size(); ++i)
        addAndMakeVisible (rows.add (new SlotRow (bridge, chain[i], i)));
    setSize (420, jmax (300, 120 + rows.size() * 52));
    resized();
    repaint();
}

void BridgeEditor::paint (Graphics& g)
{
    g.fillAll (bg);
    g.setColour (text);
    g.setFont (FontOptions (20.0f, Font::bold));
    g.drawText ("Autio", 16, 14, 60, 26, Justification::left);
    g.setColour (accent);
    g.drawText ("Engineer Bridge", 66, 14, 220, 26, Justification::left);

    const bool on = bridge.linked();
    g.setColour (on ? accent : warn);
    g.fillEllipse (18.0f, 52.0f, 9.0f, 9.0f);
    g.setColour (muted);
    g.setFont (FontOptions (13.0f));
    auto status = on ? String ("Connected to the AutioEngineer app") : String ("Waiting for the AutioEngineer app");
    if (bridge.trackName().isNotEmpty()) status << "  ·  " << bridge.trackName();
    g.drawText (status, 34, 46, getWidth() - 50, 20, Justification::left, true);

    if (rows.isEmpty())
    {
        g.setColour (muted);
        g.drawFittedText ("No plugins yet. Build this track's chain from the Mix tab in the AutioEngineer app.",
                          getLocalBounds().reduced (24).withTrimmedTop (70), Justification::centredTop, 3);
    }
}

void BridgeEditor::resized()
{
    int y = 80;
    for (auto* r : rows)
    {
        r->setBounds (12, y, getWidth() - 24, 50);
        y += 52;
    }
}
} // namespace ae
