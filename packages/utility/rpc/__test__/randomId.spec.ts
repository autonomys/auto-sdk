import { randomId } from '../src'

describe('randomId', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it.each([
    { random: 0, id: 1 },
    { random: 1 - Number.EPSILON, id: 65534 },
  ])('should return $id when Math.random returns $random', ({ random, id }) => {
    jest.spyOn(Math, 'random').mockReturnValue(random)

    expect(randomId()).toBe(id)
  })
})
