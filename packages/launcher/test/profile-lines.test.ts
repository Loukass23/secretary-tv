import assert from "node:assert/strict";
import { test } from "node:test";
import { friendLine, profileStats } from "../src/profile-lines.ts";

test("profile numbers: Simkl's when connected, this TV's marks otherwise", () => {
  const simkl = profileStats({ minutes: 90_000, movies: 1, shows: 40, episodes: 2_310 }, { titles: 9, episodes: 9, caughtUp: 9 }, 3);
  assert.deepEqual(simkl.map((s) => `${s.value} ${s.label}`), ["1,500 hours watched", "1 film", "40 shows", "2,310 episodes"]);
  const local = profileStats(null, { titles: 12, episodes: 340, caughtUp: 4 }, 3);
  assert.deepEqual(local.map((s) => `${s.value} ${s.label}`), ["12 titles watched", "340 episodes", "4 shows caught up", "3 in progress"]);
});

test("a friend's line: party first, then what plays, then when they were last seen", () => {
  const now = 1_800_000_000_000;
  const watching = { title: "A show · S1 · E2" };
  assert.equal(friendLine({ online: true, room: "K7QX2M", watching, seen: now }, now), "In a party · A show · S1 · E2");
  assert.equal(friendLine({ online: true, watching, seen: now }, now), "Watching A show · S1 · E2");
  assert.equal(friendLine({ online: true, seen: now }, now), "On Secretary now");
  assert.equal(friendLine({ online: false, seen: now - 25 * 60_000 }, now), "Seen 25 min ago");
  assert.equal(friendLine({ online: false, seen: now - 5 * 3600_000 }, now), "Seen 5 h ago");
  assert.equal(friendLine({ online: false, seen: now - 3 * 86_400_000 }, now), "Seen 3 d ago");
});
