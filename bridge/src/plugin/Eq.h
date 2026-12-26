#pragma once
// The Bridge's own three-band EQ, last in the chain. It lets Autio make EQ moves on FL
// versions whose scripts can't turn the mixer's EQ.

#include <juce_audio_basics/juce_audio_basics.h>

namespace ae
{
class Eq
{
public:
    static constexpr int bands = 3; // low shelf, mid bell, high shelf

    struct Band { std::atomic<float> db { 0.0f }, hz { 1000.0f }; };
    Band band[bands];

    Eq()
    {
        band[0].hz = 100.0f;
        band[1].hz = 1000.0f;
        band[2].hz = 8000.0f;
    }

    void prepare (double sampleRate)
    {
        rate = sampleRate;
        for (int b = 0; b < bands; ++b)
        {
            now[b] = band[b].db.load();
            nowHz[b] = 0.0f;
            for (auto& f : filter[b]) f.reset();
        }
    }

    void process (juce::AudioBuffer<float>& buffer)
    {
        const int total = buffer.getNumSamples();
        for (int b = 0; b < bands; ++b)
        {
            const float want = band[b].db.load();
            if (want == 0.0f && now[b] == 0.0f) continue; // flat: leave the sound untouched
            // Glide in short steps so a move never clicks.
            for (int at = 0; at < total; at += 32)
            {
                const int n = juce::jmin (32, total - at);
                const float hz = band[b].hz.load();
                if (now[b] != want || nowHz[b] != hz)
                {
                    const float most = (float) (60.0 * n / rate); // 60 dB a second
                    now[b] += juce::jlimit (-most, most, want - now[b]);
                    nowHz[b] = hz;
                    const auto c = make (b, hz, now[b]);
                    for (auto& f : filter[b]) f.setCoefficients (c);
                }
                for (int ch = 0; ch < juce::jmin (2, buffer.getNumChannels()); ++ch)
                    filter[b][ch].processSamples (buffer.getWritePointer (ch, at), n);
            }
        }
    }

private:
    juce::IIRCoefficients make (int b, float hz, float db) const
    {
        const double f = juce::jlimit (20.0, rate * 0.45, (double) hz);
        const float gain = juce::Decibels::decibelsToGain (db);
        if (b == 0) return juce::IIRCoefficients::makeLowShelf (rate, f, 0.7, gain);
        if (b == 2) return juce::IIRCoefficients::makeHighShelf (rate, f, 0.7, gain);
        return juce::IIRCoefficients::makePeakFilter (rate, f, 1.0, gain);
    }

    double rate = 48000.0;
    float now[bands] {};
    float nowHz[bands] {};
    juce::IIRFilter filter[bands][2];
};
} // namespace ae
