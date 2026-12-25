const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

module.exports = (check) => {
  const source = readFileSync(require.resolve('../extension/timers.js'), 'utf8');
  const { status, cooldownMs } = runInNewContext(source + '\n;UnreelTimers');
  const minute = 60_000;
  const daily = 30 * minute;
  const start = new Date(2026, 11, 31, 12).getTime();
  const midnight = new Date(2027, 0, 1).getTime();
  const last = { site: 'instagram', start, end: start + 5 * minute, spent: 25 * minute };

  check(status(undefined, start).remaining === daily, 'new day has a 30-minute budget');
  const running = status(last, start + minute);
  check(
    running.active && running.remaining === 4 * minute && !running.cooldownUntil,
    'a five-minute break charges only elapsed time'
  );
  check(
    !status({ ...last, spent: 0, end: last.end + 1 }, start).active,
    'a break over five minutes is rejected'
  );
  check(
    !status({ ...last, spent: last.spent + 1 }, start).active,
    'a break exceeding the daily budget is rejected'
  );
  check(!status({ ...last, spent: -1 }, start + minute).active, 'negative usage grants no break');
  const ended = status(last, last.end);
  check(!ended.active && ended.remaining === 0, 'the final break exhausts the daily budget');
  check(status(last, midnight).remaining === daily, 'the budget resets at local midnight');

  const stopped = { ...last, end: start + 73_500 };
  const early = status(stopped, stopped.end);
  check(
    !early.active && early.remaining === 5 * minute - 73_500,
    'ending early saves the exact unused milliseconds'
  );
  check(
    early.cooldownUntil === stopped.end + cooldownMs && cooldownMs > 0,
    'cooldown starts at the actual stop time'
  );
  check(status(stopped, stopped.end + cooldownMs).cooldownUntil === 0, 'cooldown clears at its deadline');

  const scheduled = { ...last, requestedAt: start - 10_000 };
  const pending = status(scheduled, start - 1);
  check(
    pending.pending && !pending.active && pending.remaining === 5 * minute && !pending.cooldownUntil,
    'countdown keeps the full remaining balance until the scheduled start'
  );
  check(status(scheduled, start).active, 'scheduled break unlocks at its exact start');
  check(
    status({ ...scheduled, requestedAt: start - 9999 }, start).invalid &&
      status({ ...scheduled, requestedAt: start - 10_001 }, start).invalid,
    'invalid countdown durations cannot unlock a feed'
  );
  check(status(last, start - 1).invalid, 'legacy records cannot authorize future starts');
  check(status(scheduled, scheduled.requestedAt - 1).invalid, 'future request timestamps stay blocked');
  const cancelled = { ...last, end: start, cancelled: true };
  check(
    !status(cancelled, start).active &&
      !status(cancelled, start).cooldownUntil &&
      status(cancelled, start).remaining === 5 * minute,
    'a cancelled request retains earlier usage without a new cooldown'
  );
  const acrossMidnight = {
    ...last,
    requestedAt: midnight - 5000,
    start: midnight + 5000,
    end: midnight + 5000 + 5 * minute,
  };
  check(
    status(acrossMidnight, midnight - 1).remaining === 5 * minute &&
      status(acrossMidnight, midnight).pending &&
      status(acrossMidnight, midnight).remaining === daily &&
      status(acrossMidnight, acrossMidnight.end).remaining === 25 * minute,
    'midnight during the countdown resets daily usage and charges the next day only'
  );

  const overnight = { ...last, start: midnight - 2 * minute, end: midnight + 3 * minute };
  const afterMidnight = status(overnight, midnight + minute);
  check(
    afterMidnight.active && afterMidnight.remaining === 29 * minute,
    'an overnight break charges only time since local midnight'
  );
  check(
    status(overnight, overnight.end).remaining === 27 * minute,
    'overnight usage remains charged after the break ends'
  );
  const late = { ...overnight, end: midnight - 1 };
  const rollover = status(late, midnight);
  check(
    rollover.remaining === daily && rollover.cooldownUntil === late.end + cooldownMs,
    'midnight replenishes the budget without cancelling a cooldown'
  );
};
