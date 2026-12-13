'use client'

import { useEffect } from 'react'
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap } from 'react-leaflet'
import L from 'leaflet'
import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerRetinaIcon from 'leaflet/dist/images/marker-icon-2x.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'
import type { GpsCoords } from './parking'
import 'leaflet/dist/leaflet.css'

const parkingIcon = L.icon({
  iconUrl: markerIcon.src,
  iconRetinaUrl: markerRetinaIcon.src,
  shadowUrl: markerShadow.src,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
})

function RecenterMap({ lat, lng }: { lat: number; lng: number }) {
  const map = useMap()
  useEffect(() => {
    map.setView([lat, lng], 17)
  }, [lat, lng, map])
  return null
}

interface LeafletMapProps extends GpsCoords {
  address: string | null
  onMovePin?: (lat: number, lng: number) => void
}

export default function LeafletMap({ lat, lng, accuracy, address, onMovePin }: LeafletMapProps) {
  return (
    <MapContainer
      center={[lat, lng]}
      zoom={17}
      style={{ height: '100%', width: '100%' }}
      scrollWheelZoom={false}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <RecenterMap lat={lat} lng={lng} />
      {accuracy !== null && (
        <Circle center={[lat, lng]} radius={accuracy} pathOptions={{ interactive: false }} />
      )}
      <Marker
        icon={parkingIcon}
        alt="Parking pin"
        position={[lat, lng]}
        draggable={!!onMovePin}
        eventHandlers={{
          dragend: ({ target }) => {
            const marker = target as L.Marker
            const position = marker.getLatLng().wrap()
            onMovePin?.(position.lat, position.lng)
          },
        }}
      >
        {address && <Popup>{address}</Popup>}
      </Marker>
    </MapContainer>
  )
}
