"""Loopback WebSocket server, run on its own thread so clients can never slow the camera loop."""

import asyncio
import json
import threading
from collections import deque

from websockets.asyncio.server import serve
from websockets.exceptions import ConnectionClosed

HOST = "127.0.0.1"
ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]


class Outbox:
    """What one client still has to receive: every cast, plus only the newest other message."""

    def __init__(self):
        self.pending = deque()
        self.ready = asyncio.Event()

    def put(self, message):
        if self.pending and not self.pending[-1]["cast_trigger"]:
            self.pending.pop()
        self.pending.append(message)
        self.ready.set()

    async def get(self):
        while not self.pending:
            self.ready.clear()
            await self.ready.wait()
        return self.pending.popleft()


class PoseServer:
    def __init__(self, port):
        self.port = port
        self.clients = set()
        self.loop = asyncio.new_event_loop()
        self.thread = threading.Thread(target=self.loop.run_forever, daemon=True)

    def start(self):
        """Raises OSError if the port is taken."""
        self.thread.start()

        async def listen():
            return await serve(self._handle, HOST, self.port, origins=ORIGINS)

        self.server = asyncio.run_coroutine_threadsafe(listen(), self.loop).result()
        self.port = self.server.sockets[0].getsockname()[1]

    def publish(self, message):
        """Thread safe and never blocks."""
        self.loop.call_soon_threadsafe(self._fan_out, message)

    def _fan_out(self, message):
        for outbox in self.clients:
            outbox.put(message)

    async def _handle(self, connection):
        outbox = Outbox()
        self.clients.add(outbox)

        async def send():
            seq = 0
            while True:
                message = await outbox.get()
                await connection.send(json.dumps({**message, "seq": seq}, allow_nan=False))
                seq += 1

        sender = asyncio.create_task(send())
        try:
            await connection.wait_closed()
        finally:
            self.clients.discard(outbox)
            sender.cancel()
            try:
                await sender
            except (asyncio.CancelledError, ConnectionClosed):
                pass

    def stop(self):
        async def close():
            self.server.close()
            await self.server.wait_closed()

        try:
            asyncio.run_coroutine_threadsafe(close(), self.loop).result(timeout=3)
        except TimeoutError:
            pass
        self.loop.call_soon_threadsafe(self.loop.stop)
        self.thread.join(timeout=3)
