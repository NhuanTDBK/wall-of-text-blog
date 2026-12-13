export interface GpsCoords {
  lat: number
  lng: number
  accuracy: number | null
}

export interface ParkingDetails {
  floor: string
  zone: string
  slot: string
}

export interface SavedSpot extends ParkingDetails {
  gps: GpsCoords | null
  address: string | null
  savedAt: string
}

export const STORAGE_KEY = 'carpark-saved-spot'
const CAPTURE_TIMEOUT = 15_000
const TARGET_ACCURACY = 10

function isGpsCoords(value: unknown): value is GpsCoords {
  if (typeof value !== 'object' || value === null) return false
  const { lat, lng, accuracy } = value as Partial<GpsCoords>
  return (
    typeof lat === 'number' &&
    Number.isFinite(lat) &&
    Math.abs(lat) <= 90 &&
    typeof lng === 'number' &&
    Number.isFinite(lng) &&
    Math.abs(lng) <= 180 &&
    (accuracy === null ||
      (typeof accuracy === 'number' && Number.isFinite(accuracy) && accuracy >= 0))
  )
}

export function readSpot(storage: Pick<Storage, 'getItem'>): SavedSpot | null {
  const raw = storage.getItem(STORAGE_KEY)
  if (raw === null) return null

  const spot = JSON.parse(raw) as Partial<SavedSpot> | null
  if (
    !spot ||
    typeof spot.floor !== 'string' ||
    typeof spot.zone !== 'string' ||
    typeof spot.slot !== 'string' ||
    typeof spot.savedAt !== 'string' ||
    (spot.address !== null && typeof spot.address !== 'string') ||
    (spot.gps !== null && !isGpsCoords(spot.gps))
  ) {
    throw new Error('Invalid saved parking spot')
  }
  return spot as SavedSpot
}

export function writeSpot(storage: Pick<Storage, 'getItem' | 'setItem'>, spot: SavedSpot) {
  const raw = JSON.stringify(spot)
  storage.setItem(STORAGE_KEY, raw)
  if (storage.getItem(STORAGE_KEY) !== raw) throw new Error('Could not verify saved parking spot')
}

export function captureLocation(
  geolocation: Pick<Geolocation, 'watchPosition' | 'clearWatch'>,
  onComplete: (position: GpsCoords | null, error?: string) => void
) {
  let best: (GpsCoords & { accuracy: number }) | null = null
  let watchId: number | undefined
  let active = true
  let error = 'Location request timed out. Try again in an open area or enter the parking details.'

  const cancel = () => {
    if (!active) return
    active = false
    clearTimeout(timer)
    if (watchId !== undefined) geolocation.clearWatch(watchId)
  }

  const finish = () => {
    if (!active) return
    cancel()
    onComplete(best, best ? undefined : error)
  }

  const timer = setTimeout(finish, CAPTURE_TIMEOUT)

  try {
    watchId = geolocation.watchPosition(
      ({ coords }) => {
        if (!active) return
        const fix = { lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }
        if (!isGpsCoords(fix)) return
        if (!best || fix.accuracy < best.accuracy) best = fix
        if (fix.accuracy <= TARGET_ACCURACY) finish()
      },
      ({ code }) => {
        if (!active) return
        if (code === 1) {
          error =
            'Location access was denied. Allow it in your browser or enter the parking details.'
          finish()
        } else if (code === 2) {
          error = 'Location is unavailable. Try an open area or enter the parking details.'
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: CAPTURE_TIMEOUT }
    )
    if (!active) geolocation.clearWatch(watchId)
  } catch {
    error =
      'Could not start location capture. Check your browser settings or enter the parking details.'
    finish()
  }

  return cancel
}
