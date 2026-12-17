import { weightedRequestConcurrencyController } from '../src/concurrency/weightedRequestsConcurrencyController'

const mockRequest = async (id: number) => {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(`Response from request ${id}`)
    }, 100)
  })
}

const mockTimestampedRequest = async () => {
  const timestamp = Date.now()
  return new Promise<number>((resolve) => {
    setTimeout(() => {
      resolve(timestamp)
    }, 100)
  })
}

const flushImmediates = () => new Promise<void>((resolve) => setImmediate(resolve))

const trackJobs = (maxConcurrency: number, ensureOrder: boolean) => {
  const controller = weightedRequestConcurrencyController(maxConcurrency, ensureOrder)
  const started: string[] = []
  let activeWeight = 0
  let peakWeight = 0

  const submit = (name: string, weight: number) => {
    let release!: () => void
    const released = new Promise<void>((resolve) => (release = resolve))
    const done = controller(async () => {
      started.push(name)
      activeWeight += weight
      peakWeight = Math.max(peakWeight, activeWeight)
      await released
      activeWeight -= weight
    }, weight)

    return {
      finish: () => {
        release()
        return done
      },
    }
  }

  return { controller, submit, started, getPeakWeight: () => peakWeight }
}

describe('MultirequestAsyncController', () => {
  it('should handle multiple requests resolving in order', async () => {
    const maxConcurrency = 2
    const controller = weightedRequestConcurrencyController(maxConcurrency)
    const requests = Array.from({ length: 5 }, (_, i) => () => mockRequest(i + 1))

    const results = await Promise.all(requests.map((request) => controller(request, 1)))

    expect(results).toEqual([
      'Response from request 1',
      'Response from request 2',
      'Response from request 3',
      'Response from request 4',
      'Response from request 5',
    ])
  })

  it('should handle multiple requests applying without exceeding max concurrency', async () => {
    let counter = 0
    const maxConcurrency = 3
    const requests = Array.from({ length: 5 }, () => async () => {
      if (counter > maxConcurrency) throw new Error('Too many requests')
      counter++
      await mockRequest(counter)
      counter--
    })

    const controller = weightedRequestConcurrencyController(maxConcurrency)
    await expect(
      Promise.all(requests.map((request) => controller(request, 1))),
    ).resolves.not.toThrow()
  })

  it('should handle multiple requests applying without exceeding max concurrency (different weights)', async () => {
    const maxConcurrency = 10
    let counter = 0
    const requests = Array.from({ length: 10 }, (_, i) => async () => {
      if (counter > maxConcurrency) throw new Error('Too many requests')
      counter += i
      await mockRequest(counter)
      counter -= i
    })

    const controller = weightedRequestConcurrencyController(maxConcurrency)
    await expect(
      Promise.all(requests.map((request, i) => controller(request, i))),
    ).resolves.not.toThrow()
  })

  it('should handle light weight requests', async () => {
    const maxConcurrency = 4
    const weights = [3, 3, 3, 1]
    const requests = weights.map(() => mockTimestampedRequest)

    const controller = weightedRequestConcurrencyController(maxConcurrency)
    const results = await Promise.all(requests.map((request, i) => controller(request, weights[i])))

    expect(results[0]).toBeLessThanOrEqual(results[3])
    expect(results[3]).toBeLessThanOrEqual(results[1])
    expect(results[1]).toBeLessThanOrEqual(results[2])
  })

  it('should respect order of execution (using ensureOrder flag)', async () => {
    const maxConcurrency = 4
    const weights = [3, 3, 3, 1]
    const requests = weights.map(() => mockTimestampedRequest)

    const controller = weightedRequestConcurrencyController(maxConcurrency, true)
    const results = await Promise.all(requests.map((request, i) => controller(request, weights[i])))

    for (let i = 0; i < results.length - 1; i++) {
      expect(results[i]).toBeLessThanOrEqual(results[i + 1])
    }
  })

  it.each([false, true])(
    'should not exceed max concurrency when a job is submitted right after another finishes (ensureOrder: %s)',
    async (ensureOrder) => {
      const { submit, started, getPeakWeight } = trackJobs(1, ensureOrder)
      const first = submit('first', 1)
      const second = submit('second', 1)

      await first.finish()
      const third = submit('third', 1)
      await flushImmediates()
      expect(started).toEqual(['first', 'second'])

      await Promise.all([second.finish(), third.finish()])
      expect(started).toEqual(['first', 'second', 'third'])
      expect(getPeakWeight()).toBe(1)
    },
  )

  it.each([
    { ensureOrder: false, expectedStarted: ['a', 'b', 'c', 'd', 'f'] },
    { ensureOrder: true, expectedStarted: ['a', 'b', 'c', 'd'] },
  ])(
    'should start every queued job that fits when a job finishes (ensureOrder: $ensureOrder)',
    async ({ ensureOrder, expectedStarted }) => {
      const { submit, started, getPeakWeight } = trackJobs(10, ensureOrder)
      const a = submit('a', 6)
      submit('b', 4)
      submit('c', 2)
      submit('d', 1)
      submit('e', 8)
      submit('f', 1)
      expect(started).toEqual(['a', 'b'])

      await a.finish()
      await flushImmediates()
      expect(started).toEqual(expectedStarted)
      expect(getPeakWeight()).toBe(10)
    },
  )

  it('should start a queued job before one submitted right after capacity is freed (using ensureOrder flag)', async () => {
    const { submit, started } = trackJobs(2, true)
    const first = submit('first', 2)
    submit('second', 1)

    await first.finish()
    submit('third', 1)
    await flushImmediates()
    expect(started).toEqual(['first', 'second', 'third'])
  })

  it.each([false, true])(
    'should let the event loop run between queued jobs (ensureOrder: %s)',
    async (ensureOrder) => {
      const controller = weightedRequestConcurrencyController(1, ensureOrder)
      const maxRuns = 100
      let runs = 0
      let stopped = false
      setImmediate(() => (stopped = true))

      const resubmitUntilStopped = async () => {
        runs++
        if (!stopped && runs < maxRuns) void controller(resubmitUntilStopped, 1)
      }
      await controller(resubmitUntilStopped, 1)
      await flushImmediates()

      expect(runs).toBeLessThan(maxRuns)
    },
  )

  describe('when a job throws before returning a promise', () => {
    const throwingJob = (): Promise<void> => {
      throw new Error('Failed')
    }

    it('should reject and free its capacity if it started immediately', async () => {
      const { controller } = trackJobs(1, false)

      await expect(controller(throwingJob, 1)).rejects.toThrow('Failed')
      await expect(controller(async () => 'ran', 1)).resolves.toBe('ran')
    })

    it('should reject and free its capacity if it was submitted at the limit', async () => {
      const { controller, submit } = trackJobs(1, false)
      const first = submit('first', 1)
      const result = controller(throwingJob, 1)
      await first.finish()

      await expect(result).rejects.toThrow('Failed')
      await expect(controller(async () => 'ran', 1)).resolves.toBe('ran')
    })

    it('should reject and free its capacity if it was submitted right after another job finished', async () => {
      const { controller, submit } = trackJobs(2, true)
      const first = submit('first', 2)
      const second = submit('second', 1)
      await first.finish()
      const result = controller(throwingJob, 1)
      await second.finish()

      await expect(result).rejects.toThrow('Failed')
      await expect(controller(async () => 'ran', 2)).resolves.toBe('ran')
    })
  })
})
