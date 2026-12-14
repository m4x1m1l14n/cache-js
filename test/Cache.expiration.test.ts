import { Cache } from '../src/classes/Cache';

describe('Cache expiration', () => {
	const ttl = 10_000;
	let cache: Cache<number, string>;

	beforeEach(() => {
		jest.useFakeTimers({ now: 0 });
		cache = new Cache();
	});

	afterEach(() => {
		cache.destroy();
		jest.useRealTimers();
	});

	test('expires once at the deadline without a lookup', () => {
		const expired = jest.fn();
		cache.set(1, 'value', ttl, expired);

		jest.advanceTimersByTime(ttl - 1);
		expect(expired).not.toHaveBeenCalled();
		expect(cache.size).toBe(1);

		jest.advanceTimersByTime(1);
		// A lookup here could trigger lazy expiration and hide a missed timer.
		expect(expired).toHaveBeenCalledWith('value');
		expect(cache.size).toBe(0);

		jest.advanceTimersByTime(ttl);
		expect(cache.has(1)).toBe(false);
		expect(expired).toHaveBeenCalledTimes(1);
	});

	test.each(['get', 'has', 'take'] as const)('%s rejects an expired entry before the timer runs', (method) => {
		const expired = jest.fn();
		cache.set(1, 'value', ttl, expired);

		// Move the clock without delivering the scheduled callback.
		jest.setSystemTime(ttl);
		expect(cache[method](1)).toBe(method === 'has' ? false : undefined);
		expect(cache.size).toBe(0);
		expect(expired).toHaveBeenCalledWith('value');

		jest.advanceTimersByTime(ttl);
		expect(expired).toHaveBeenCalledTimes(1);
	});

	test('refresh moves the deadline but cannot revive an entry at its new deadline', () => {
		const expired = jest.fn();
		cache.set(1, 'value', ttl, expired);

		jest.advanceTimersByTime(ttl - 1);
		expect(cache.get(1, true)).toBe('value');
		jest.advanceTimersByTime(1);
		expect(expired).not.toHaveBeenCalled();

		jest.setSystemTime(2 * ttl - 1);
		expect(cache.get(1, true)).toBeUndefined();
		expect(expired).toHaveBeenCalledTimes(1);
	});

	test('expires every entry due together and schedules the next deadline', () => {
		const expired = jest.fn();
		cache.set(1, 'first', ttl, expired);
		cache.set(2, 'second', ttl, expired);
		cache.set(3, 'later', ttl + 1, expired);

		jest.advanceTimersByTime(ttl);
		expect(expired).toHaveBeenCalledTimes(2);
		expect(expired).toHaveBeenCalledWith('first');
		expect(expired).toHaveBeenCalledWith('second');
		expect(cache.size).toBe(1);

		jest.advanceTimersByTime(1);
		expect(expired).toHaveBeenCalledTimes(3);
		expect(expired).toHaveBeenLastCalledWith('later');
		expect(cache.size).toBe(0);
	});

	test('taking a live entry cancels its expiration', () => {
		const expired = jest.fn();
		cache.set(1, 'value', ttl, expired);

		jest.advanceTimersByTime(ttl - 1);
		expect(cache.take(1)).toBe('value');
		jest.advanceTimersByTime(ttl);
		expect(expired).not.toHaveBeenCalled();
		expect(cache.size).toBe(0);
	});

	test('a zero TTL expires on the first read, even in the same millisecond', () => {
		const expired = jest.fn();
		cache.set(1, 'value', 0, expired);

		expect(cache.get(1)).toBeUndefined();
		jest.runOnlyPendingTimers();
		expect(expired).toHaveBeenCalledTimes(1);
	});

	test('schedules fractional TTLs at the first whole millisecond after the deadline', () => {
		const expired = jest.fn();
		cache.set(1, 'value', 10.5, expired);

		jest.advanceTimersToNextTimer();
		expect(Date.now()).toBe(11);
		expect(expired).toHaveBeenCalledTimes(1);
	});

	test('rechecks a long TTL at the timer limit and expires after the remaining delay', () => {
		const maxDelay = 2 ** 31 - 1;
		const expired = jest.fn();
		cache.set(1, 'value', maxDelay + 10, expired);

		jest.advanceTimersToNextTimer();
		expect(Date.now()).toBe(maxDelay);
		expect(expired).not.toHaveBeenCalled();

		jest.advanceTimersByTime(10);
		expect(expired).toHaveBeenCalledTimes(1);
		expect(cache.size).toBe(0);
	});
});
