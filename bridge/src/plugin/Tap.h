#pragma once
// Copies sound off the audio thread and sends it to the app, so Autio can hear.
// "in" is the insert before the chain (the microphone, when FL monitors it); "out" is after it.
// Off until the app asks, and it stops by itself when the app goes away.

#include <juce_audio_basics/juce_audio_basics.h>
#include "AppLink.h"

namespace ae
{
class Tap
{
public:
    explicit Tap (const char* nameOfPoint) : point (nameOfPoint) { store.setSize (2, room); }

    // Message thread. targetRate 0 keeps the host's rate; otherwise mono at that rate.
    void set (bool shouldRun, int targetRate)
    {
        const juce::ScopedLock sl (drainLock);
        on = false;
        target = targetRate;
        fifo.reset();
        resampler.reset();
        carry.clearQuick();
        low[0].reset();
        low[1].reset();
        on = shouldRun;
    }

    bool running() const { return on.load(); }

    // Audio thread: never waits, never allocates.
    void push (const juce::AudioBuffer<float>& b)
    {
        if (! on.load() || b.getNumChannels() == 0) return;
        const int n = b.getNumSamples();
        if (fifo.getFreeSpace() < n) return; // the app is slow: drop, don't block
        const auto scope = fifo.write (n);
        for (int ch = 0; ch < 2; ++ch)
        {
            const auto* src = b.getReadPointer (juce::jmin (ch, b.getNumChannels() - 1));
            if (scope.blockSize1 > 0) store.copyFrom (ch, scope.startIndex1, src, scope.blockSize1);
            if (scope.blockSize2 > 0) store.copyFrom (ch, scope.startIndex2, src + scope.blockSize1, scope.blockSize2);
        }
    }

    // Sender thread, every 50 ms or so.
    void drain (AppLink& link, const juce::String& id, double hostRate)
    {
        const juce::ScopedLock sl (drainLock);
        if (! on.load() || hostRate <= 0) return;
        const int n = fifo.getNumReady();
        if (n < (int) (hostRate * 0.04)) return;
        juce::AudioBuffer<float> got (2, n);
        {
            const auto scope = fifo.read (n);
            for (int ch = 0; ch < 2; ++ch)
            {
                if (scope.blockSize1 > 0) got.copyFrom (ch, 0, store, ch, scope.startIndex1, scope.blockSize1);
                if (scope.blockSize2 > 0) got.copyFrom (ch, scope.blockSize1, store, ch, scope.startIndex2, scope.blockSize2);
            }
        }
        int channels = 2;
        int count = n;
        double rate = hostRate;
        juce::AudioBuffer<float> small;
        if (target > 0 && target < hostRate)
        {
            // Mono, with everything the lower rate can't carry filtered out first.
            got.addFrom (0, 0, got, 1, 0, n);
            got.applyGain (0, 0, n, 0.5f);
            const auto c = juce::IIRCoefficients::makeLowPass (hostRate, target * 0.42);
            for (auto& f : low)
            {
                f.setCoefficients (c);
                f.processSamples (got.getWritePointer (0), n);
            }
            const double ratio = hostRate / target;
            carry.addArray (got.getReadPointer (0), n);
            count = juce::jmax (0, (int) ((carry.size() - 8) / ratio));
            small.setSize (1, juce::jmax (1, count));
            const int used = resampler.process (ratio, carry.getRawDataPointer(), small.getWritePointer (0), count);
            carry.removeRange (0, used);
            channels = 1;
            rate = target;
            if (count == 0) return;
        }
        const auto& from = channels == 1 ? small : got;
        juce::MemoryBlock pcm ((size_t) (count * channels * 2));
        auto* p = static_cast<juce::int16*> (pcm.getData());
        for (int i = 0; i < count; ++i)
            for (int ch = 0; ch < channels; ++ch)
                *p++ = (juce::int16) juce::ByteOrder::swapIfBigEndian ((juce::uint16) (juce::int16) juce::roundToInt (juce::jlimit (-1.0f, 1.0f, from.getSample (ch, i)) * 32767.0f));
        auto* o = new juce::DynamicObject();
        o->setProperty ("t", "sound");
        o->setProperty ("id", id);
        o->setProperty ("point", point);
        o->setProperty ("rate", rate);
        o->setProperty ("channels", channels);
        o->setProperty ("pcm", juce::Base64::toBase64 (pcm.getData(), pcm.getSize()));
        if (! link.send (juce::var (o))) on = false; // nobody is listening any more
    }

private:
    static constexpr int room = 1 << 17; // over a second, even at 96 kHz
    const char* point;
    std::atomic<bool> on { false };
    int target = 0;
    juce::AbstractFifo fifo { room };
    juce::AudioBuffer<float> store;
    juce::CriticalSection drainLock; // never taken on the audio thread
    juce::LagrangeInterpolator resampler;
    juce::IIRFilter low[2];
    juce::Array<float> carry;
};
} // namespace ae
