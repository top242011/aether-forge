import asyncio
import json
import time

import pytest
from synth import BEAM, REST, Run
from websockets.asyncio.client import connect
from websockets.exceptions import InvalidStatus

from aether_vision.server import HOST, ORIGINS, Outbox, PoseServer

GAME = ORIGINS[0]
FIELDS = {
    "v", "type", "seq", "t_ms", "tracking", "spell_pose", "charge", "aim_dir", "hand_pos", "element",
    "cast_trigger",
}


@pytest.fixture
def server():
    s = PoseServer(0)
    s.start()
    yield s
    s.stop()


def test_binds_to_loopback_only(server):
    assert HOST == "127.0.0.1"
    assert {sock.getsockname()[0] for sock in server.server.sockets} == {"127.0.0.1"}


@pytest.mark.parametrize("origin", ["https://evil.example", "http://localhost:3000", "null", None])
def test_other_origins_are_rejected(server, origin):
    async def attempt():
        async with connect(f"ws://{HOST}:{server.port}", origin=origin):
            pass

    with pytest.raises(InvalidStatus):
        asyncio.run(attempt())


def wait_for_clients(server, count):
    deadline = time.monotonic() + 5
    while len(server.clients) != count:
        assert time.monotonic() < deadline
        time.sleep(0.01)


def test_every_message_matches_the_contract_and_seq_restarts(server):
    messages = Run().hold(REST).move(BEAM).hold(BEAM).empty(10).messages

    async def read():
        async with connect(f"ws://{HOST}:{server.port}", origin=ORIGINS[1]) as ws:
            await asyncio.to_thread(wait_for_clients, server, 1)
            got = []
            for message in messages:
                server.publish(message)
                got.append(json.loads(await asyncio.wait_for(ws.recv(), 2)))
        await asyncio.to_thread(wait_for_clients, server, 0)
        return got

    for _ in range(2):
        got = asyncio.run(read())
        assert [m["seq"] for m in got] == list(range(len(messages)))
        for m in got:
            assert set(m) == FIELDS
            assert m["v"] == 1 and m["type"] == "pose" and m["element"] is None
            assert isinstance(m["t_ms"], int) and isinstance(m["cast_trigger"], bool)
            assert 0 <= m["charge"] <= 1 and len(m["aim_dir"]) == 3
            assert sum(c * c for c in m["aim_dir"]) == pytest.approx(1, abs=1e-3)
            assert set(m["hand_pos"]) == {"left", "right"}


def test_outbox_merges_old_messages_but_never_casts():
    async def scenario():
        box = Outbox()
        for i in range(100):
            box.put({"i": i, "cast_trigger": i in (10, 11, 50)})
        return [(await box.get())["i"] for _ in range(len(box.pending))]

    assert asyncio.run(scenario()) == [10, 11, 50, 99]


def test_slow_client_still_gets_the_cast_and_does_not_block(server):
    async def scenario():
        url = f"ws://{HOST}:{server.port}"
        # A client that reads nothing while a lot of data arrives, so the server has to wait for it.
        async with connect(url, origin=GAME, max_queue=1) as slow, connect(url, origin=GAME) as fast:
            await asyncio.to_thread(wait_for_clients, server, 2)
            padding = "x" * 20_000
            started = time.monotonic()
            for i in range(2000):
                server.publish({"i": i, "cast_trigger": i == 500, "padding": padding})
            assert time.monotonic() - started < 1  # publishing never waits for a client
            server.publish({"i": "end", "cast_trigger": False})

            async def drain(ws):
                got = []
                while not got or got[-1]["i"] != "end":
                    got.append(json.loads(await ws.recv()))
                return got

            for got in await asyncio.wait_for(asyncio.gather(drain(fast), drain(slow)), 30):
                assert [m["i"] for m in got if m["cast_trigger"]] == [500]
                assert len(got) < 2000

    asyncio.run(scenario())
