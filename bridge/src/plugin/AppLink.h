#pragma once
// Line-delimited JSON over a localhost TCP socket to the AutioEngineer app.
// The app listens on 127.0.0.1:47810; every Bridge instance connects to it as a client,
// so the app sees each insert the Bridge sits on. Reconnects by itself.

#include <juce_core/juce_core.h>
#include <functional>

namespace ae
{
constexpr int appPort = 47810;

class AppLink : private juce::Thread
{
public:
    // onMessage and onConnected are called on the link's own thread.
    std::function<void (const juce::var&)> onMessage;
    std::function<void()> onConnected;

    AppLink();
    ~AppLink() override;

    void start();
    void stop();
    bool send (const juce::var& message);
    bool isConnected() const { return connected.load(); }

private:
    void run() override;

    juce::CriticalSection socketLock;
    std::unique_ptr<juce::StreamingSocket> socket;
    std::atomic<bool> connected { false };
};
} // namespace ae
