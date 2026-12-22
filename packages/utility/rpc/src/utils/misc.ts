export const unresolvablePromise = new Promise<void>(() => {})

export const schedule = setTimeout

// Starts at 1 because servers on older versions treat id 0 as a missing id
export const randomId = () => 1 + Math.floor(Math.random() * 65534)
