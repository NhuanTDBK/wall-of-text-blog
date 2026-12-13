'use client'

import { useState, useEffect, useRef } from 'react'
import {
  captureLocation,
  readSpot,
  STORAGE_KEY,
  writeSpot,
  type GpsCoords,
  type ParkingDetails,
  type SavedSpot,
} from './parking'
import dynamic from 'next/dynamic'

// Dynamically import Leaflet map to avoid SSR issues
const LeafletMap = dynamic(() => import('./LeafletMap'), { ssr: false })

const FLOORS = ['B3', 'B2', 'B1', 'G', '1', '2', '3', '4', '5']
const ZONES = ['A', 'B', 'C', 'D', 'E', 'F']

async function reverseGeocode(gps: GpsCoords, signal: AbortSignal): Promise<string | null> {
  const res = await fetch(
    `https://nominatim.openstreetmap.org/reverse?format=json&lat=${gps.lat}&lon=${gps.lng}`,
    { headers: { 'Accept-Language': 'en' }, signal }
  )
  if (!res.ok) return null
  const data = await res.json()
  return typeof data.display_name === 'string' ? data.display_name : null
}

function formatCoordinates(gps: GpsCoords) {
  return `${gps.lat}, ${gps.lng}`
}

function accuracyLabel(gps: GpsCoords) {
  if (gps.accuracy === null) return 'Manually placed pin'
  return `GPS accuracy: ±${Math.ceil(gps.accuracy)} m`
}

export default function CarParkLocator() {
  const [savedSpot, setSavedSpot] = useState<SavedSpot | null>(null)
  const [restored, setRestored] = useState(false)
  const [storageError, setStorageError] = useState('')
  const [saved, setSaved] = useState(false)
  const [copyStatus, setCopyStatus] = useState('')
  const [draft, setDraft] = useState<Partial<ParkingDetails>>({})
  const [gps, setGps] = useState<GpsCoords | null>(null)
  const [lookup, setLookup] = useState<{ gps: GpsCoords; address: string | null } | null>(null)
  const [gettingLocation, setGettingLocation] = useState(false)
  const [gpsError, setGpsError] = useState('')
  const cancelCapture = useRef<(() => void) | null>(null)

  const floor = draft.floor ?? savedSpot?.floor ?? 'B1'
  const zone = draft.zone ?? savedSpot?.zone ?? 'A'
  const slot = draft.slot ?? savedSpot?.slot ?? ''
  const matchesSavedPin =
    !!gps && gps.lat === savedSpot?.gps?.lat && gps.lng === savedSpot?.gps?.lng
  const address = matchesSavedPin
    ? savedSpot.address
    : lookup && lookup.gps === gps
      ? lookup.address
      : null

  useEffect(() => {
    const restore = () => {
      try {
        const spot = readSpot(window.localStorage)
        setSavedSpot((previous) =>
          JSON.stringify(previous) === JSON.stringify(spot) ? previous : spot
        )
        setStorageError((error) =>
          error === 'Could not read the saved spot from this browser.' ? '' : error
        )
      } catch {
        setStorageError('Could not read the saved spot from this browser.')
      } finally {
        setRestored(true)
      }
    }
    const stopCapture = () => {
      if (!cancelCapture.current) return
      cancelCapture.current()
      cancelCapture.current = null
      setGettingLocation(false)
    }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') restore()
      else stopCapture()
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) restore()
    }
    restore()
    window.addEventListener('pageshow', restore)
    window.addEventListener('pagehide', stopCapture)
    window.addEventListener('storage', onStorage)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelCapture.current?.()
      window.removeEventListener('pageshow', restore)
      window.removeEventListener('pagehide', stopCapture)
      window.removeEventListener('storage', onStorage)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  useEffect(() => {
    if (!gps || matchesSavedPin) return
    const controller = new AbortController()
    reverseGeocode(gps, controller.signal)
      .catch(() => null)
      .then((address) => {
        if (!controller.signal.aborted) setLookup({ gps, address })
      })
    return () => controller.abort()
  }, [gps, matchesSavedPin])

  const getLocation = () => {
    if (!navigator.geolocation) {
      setGpsError(
        'Geolocation is unavailable in this browser. You can still save the parking details.'
      )
      return
    }
    setSaved(false)
    setGettingLocation(true)
    setGpsError('')
    cancelCapture.current = captureLocation(navigator.geolocation, (position, error) => {
      cancelCapture.current = null
      setGettingLocation(false)
      if (position) setGps(position)
      else
        setGpsError(error ?? 'Unable to get your location. Try again or enter the parking details.')
    })
  }

  const adjustPin = (lat: number, lng: number) => {
    setGps({ lat, lng, accuracy: null })
    setSaved(false)
  }

  const updateDetails = (details: Partial<ParkingDetails>) => {
    setDraft((current) => ({ ...current, ...details }))
    setSaved(false)
  }

  const resetDraft = () => {
    cancelCapture.current?.()
    cancelCapture.current = null
    setGettingLocation(false)
    setGps(null)
    setLookup(null)
    setGpsError('')
    setDraft({})
  }

  const saveSpot = () => {
    const spot: SavedSpot = {
      gps: gps ?? savedSpot?.gps ?? null,
      address: gps ? address : (savedSpot?.address ?? null),
      floor,
      zone,
      slot,
      savedAt: new Date().toISOString(),
    }
    setSaved(false)
    try {
      writeSpot(window.localStorage, spot)
    } catch {
      setStorageError('Could not save the parking spot in this browser. Your edits are still here.')
      return
    }
    setSavedSpot(spot)
    resetDraft()
    setStorageError('')
    setCopyStatus('')
    setSaved(true)
  }

  const clearSpot = () => {
    if (!window.confirm('Clear your saved parking spot?')) return
    setSaved(false)
    try {
      window.localStorage.removeItem(STORAGE_KEY)
      if (window.localStorage.getItem(STORAGE_KEY) !== null) throw new Error('Spot was not cleared')
    } catch {
      setStorageError('Could not clear the saved spot from this browser.')
      return
    }
    setSavedSpot(null)
    resetDraft()
    setStorageError('')
    setCopyStatus('')
  }

  const copyCoordinates = async (position: GpsCoords) => {
    try {
      await navigator.clipboard.writeText(formatCoordinates(position))
      setCopyStatus('Coordinates copied.')
    } catch {
      setCopyStatus('Could not copy automatically. Select and copy the coordinates above.')
    }
  }

  return (
    <div
      className="flex min-h-dvh flex-col items-center justify-start bg-gray-50 px-4 pt-10 pb-10 dark:bg-gray-950"
      style={{ paddingBottom: 'max(2.5rem, env(safe-area-inset-bottom))' }}
    >
      <div className="w-full max-w-sm rounded-2xl bg-white shadow-lg dark:bg-gray-900">
        {/* Header */}
        <div className="rounded-t-2xl bg-blue-600 px-6 py-5 text-white dark:bg-blue-700">
          <div className="flex items-center gap-3">
            <span className="text-3xl">🅿️</span>
            <div>
              <h1 className="text-xl font-bold tracking-tight">Car Park Locator</h1>
              <p className="text-sm text-blue-100">Remember where you parked</p>
            </div>
          </div>
        </div>

        <div className="space-y-5 px-6 py-6">
          {!restored && <p role="status">Checking for a saved parking spot…</p>}
          {savedSpot && (
            <section
              aria-labelledby="saved-spot"
              className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-800 dark:bg-emerald-900/20"
            >
              <div className="flex items-center justify-between gap-2">
                <h2
                  id="saved-spot"
                  className="font-semibold text-emerald-800 dark:text-emerald-300"
                >
                  Saved Parking Spot
                </h2>
                <button
                  type="button"
                  onClick={clearSpot}
                  className="px-2 py-2 text-sm text-red-700 underline dark:text-red-300"
                >
                  Clear
                </button>
              </div>
              <p className="font-bold text-gray-900 dark:text-white">
                Floor {savedSpot.floor} · Zone {savedSpot.zone}
                {savedSpot.slot && ` · #${savedSpot.slot}`}
              </p>
              <p className="text-xs text-gray-600 dark:text-gray-300">
                Saved{' '}
                {savedSpot.savedAt.includes('T') && Number.isFinite(Date.parse(savedSpot.savedAt))
                  ? new Date(savedSpot.savedAt).toLocaleString()
                  : `at ${savedSpot.savedAt}`}
              </p>
              {savedSpot.address && (
                <p className="text-sm text-gray-700 dark:text-gray-300">{savedSpot.address}</p>
              )}
              {savedSpot.gps ? (
                <>
                  <p className="font-mono text-xs break-all select-all">
                    {formatCoordinates(savedSpot.gps)}
                  </p>
                  <p className="text-xs">{accuracyLabel(savedSpot.gps)}</p>
                  <div className="h-48 w-full overflow-hidden rounded-xl">
                    <LeafletMap {...savedSpot.gps} address={savedSpot.address} />
                  </div>
                  <div className="flex flex-wrap gap-x-4 text-sm font-medium text-blue-800 dark:text-blue-300">
                    <a
                      className="py-2 underline"
                      href={`https://maps.apple.com/?ll=${savedSpot.gps.lat},${savedSpot.gps.lng}&q=Parked%20car`}
                    >
                      Open in Apple Maps
                    </a>
                    <button
                      type="button"
                      className="py-2 underline"
                      onClick={() => savedSpot.gps && void copyCoordinates(savedSpot.gps)}
                    >
                      Copy Coordinates
                    </button>
                  </div>
                  {copyStatus && (
                    <p role="status" className="text-xs">
                      {copyStatus}
                    </p>
                  )}
                </>
              ) : (
                <p className="text-xs text-gray-600 dark:text-gray-300">No coordinates saved</p>
              )}
            </section>
          )}

          <section
            aria-labelledby="draft-location"
            className="space-y-3 rounded-xl border border-gray-200 p-4 dark:border-gray-700"
          >
            <h2 id="draft-location" className="text-sm font-semibold">
              Parking Pin
            </h2>
            <button
              type="button"
              onClick={getLocation}
              disabled={!restored || gettingLocation}
              className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60 dark:bg-blue-500 dark:hover:bg-blue-600"
            >
              {gettingLocation ? 'Getting location…' : 'Get My Location'}
            </button>
            {savedSpot?.gps && !gps && !gettingLocation && (
              <button
                type="button"
                className="py-2 text-sm text-blue-800 underline dark:text-blue-300"
                onClick={() => setGps(savedSpot.gps)}
              >
                Adjust Saved Pin
              </button>
            )}
            {gpsError && (
              <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                {gpsError}
              </p>
            )}
            {gps && (
              <>
                <p className="font-mono text-xs break-all">{formatCoordinates(gps)}</p>
                <p className="text-xs">{accuracyLabel(gps)}</p>
                {gps.accuracy !== null && gps.accuracy > 20 && (
                  <p className="text-sm text-amber-800 dark:text-amber-300">
                    GPS is approximate here. Adjust the pin and enter the floor, zone or slot. Check
                    that Precise Location is enabled on your iPhone.
                  </p>
                )}
                <p className="text-xs text-gray-600 dark:text-gray-300">
                  Drag the pin to adjust where you parked.
                </p>
                {address && <p className="text-sm">{address}</p>}
                <div className="h-56 w-full overflow-hidden rounded-xl">
                  <LeafletMap
                    {...gps}
                    address={address}
                    onMovePin={gettingLocation ? undefined : adjustPin}
                  />
                </div>
              </>
            )}
          </section>

          {/* Parking Details */}
          <div className="rounded-xl border border-gray-200 p-4 dark:border-gray-700">
            <p className="mb-3 text-xs font-semibold tracking-widest text-gray-500 uppercase dark:text-gray-400">
              Parking Details
            </p>
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <label
                  htmlFor="select-floor"
                  className="w-12 text-sm font-medium text-gray-700 dark:text-gray-300"
                >
                  Floor
                </label>
                <select
                  id="select-floor"
                  value={floor}
                  onChange={(e) => updateDetails({ floor: e.target.value })}
                  className="flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 focus:border-blue-500 focus:outline-none dark:border-gray-600 dark:bg-gray-800 dark:text-white"
                >
                  {FLOORS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-3">
                <label
                  htmlFor="select-zone"
                  className="w-12 text-sm font-medium text-gray-700 dark:text-gray-300"
                >
                  Zone
                </label>
                <select
                  id="select-zone"
                  value={zone}
                  onChange={(e) => updateDetails({ zone: e.target.value })}
                  className="flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 focus:border-blue-500 focus:outline-none dark:border-gray-600 dark:bg-gray-800 dark:text-white"
                >
                  {ZONES.map((z) => (
                    <option key={z} value={z}>
                      Zone {z}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-3">
                <label
                  htmlFor="input-slot"
                  className="w-12 text-sm font-medium text-gray-700 dark:text-gray-300"
                >
                  Slot
                </label>
                <input
                  id="input-slot"
                  type="text"
                  value={slot}
                  onChange={(e) => updateDetails({ slot: e.target.value })}
                  placeholder="e.g. C14 (optional)"
                  className="flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-gray-900 placeholder-gray-400 focus:border-blue-500 focus:outline-none dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500"
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={saveSpot}
            disabled={!restored || gettingLocation}
            className="w-full rounded-xl bg-emerald-600 px-4 py-3 font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-60 dark:bg-emerald-500 dark:hover:bg-emerald-600"
          >
            {saved ? 'Saved!' : 'Save My Parking Spot'}
          </button>
          {saved && (
            <p role="status" className="sr-only">
              Parking spot saved.
            </p>
          )}
          {storageError && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {storageError}
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
