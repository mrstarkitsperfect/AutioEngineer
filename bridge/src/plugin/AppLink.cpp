#include "AppLink.h"

namespace ae
{
using namespace juce;

AppLink::AppLink() : Thread ("AutioEngineer link") {}

AppLink::~AppLink() { stop(); }

void AppLink::start()
{
    if (! isThreadRunning()) startThread();
}

void AppLink::stop()
{
    signalThreadShouldExit();
    {
        const ScopedLock sl (socketLock);
        if (socket) socket->close();
    }
    stopThread (3000);
}

bool AppLink::send (const var& message)
{
    const auto line = JSON::toString (message, true) + "\n";
    const ScopedLock sl (socketLock);
    if (socket == nullptr || ! socket->isConnected()) return false;
    const auto utf8 = line.toUTF8();
    const int size = (int) strlen (utf8.getAddress());
    return socket->write (utf8.getAddress(), size) == size;
}

void AppLink::run()
{
    while (! threadShouldExit())
    {
        auto s = std::make_unique<StreamingSocket>();
        if (! s->connect ("127.0.0.1", appPort, 1000))
        {
            wait (2000); // the app isn't running yet; try again soon
            continue;
        }
        {
            const ScopedLock sl (socketLock);
            socket = std::move (s);
        }
        connected = true;
        if (onConnected) onConnected();

        MemoryOutputStream pending;
        char buffer[4096];
        while (! threadShouldExit())
        {
            StreamingSocket* sock;
            {
                const ScopedLock sl (socketLock);
                sock = socket.get();
            }
            const int ready = sock->waitUntilReady (true, 250);
            if (ready < 0) break;
            if (ready == 0) continue;
            const int got = sock->read (buffer, sizeof (buffer), false);
            if (got <= 0) break;
            pending.write (buffer, (size_t) got);

            // Hand over every complete line.
            auto text = pending.toString();
            int nl;
            while ((nl = text.indexOfChar ('\n')) >= 0)
            {
                const auto line = text.substring (0, nl).trim();
                text = text.substring (nl + 1);
                if (line.isNotEmpty() && onMessage)
                {
                    var parsed;
                    if (JSON::parse (line, parsed).wasOk()) onMessage (parsed);
                }
            }
            pending.reset();
            pending << text;
        }

        connected = false;
        {
            const ScopedLock sl (socketLock);
            if (socket) socket->close();
            socket.reset();
        }
        wait (1000);
    }
}
} // namespace ae
