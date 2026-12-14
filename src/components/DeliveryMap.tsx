import { useEffect, useMemo, useState } from "react";
import { MapContainer, TileLayer, Marker, Polyline, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import { LocateFixed, Loader2 } from "lucide-react";

// Fix default Leaflet marker icons missing in bundlers
// eslint-disable-next-line @typescript-eslint/no-explicit-any
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
});

const amberPin = (emoji: string, pulse = false) =>
  L.divIcon({
    className: "",
    html: `<div class="${pulse ? "pulse-pin" : ""}" style="display:grid;place-items:center;width:44px;height:44px;border-radius:50%;background:linear-gradient(135deg,#f59e0b,#fcd34d);box-shadow:0 8px 24px rgba(245,158,11,0.5);font-size:22px;border:2px solid #0a0a0b;">${emoji}</div>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });

function FitBounds({ points }: { points: [number, number][] }) {
  const map = useMap();
  useEffect(() => {
    if (points.length >= 2) map.fitBounds(points as L.LatLngBoundsLiteral, { padding: [50, 50] });
  }, [map, points]);
  return null;
}

function Recenter({ position }: { position: [number, number] }) {
  const map = useMap();
  useEffect(() => {
    map.flyTo(position, map.getZoom(), { duration: 1.5 });
  }, [map, position]);
  return null;
}

function ClickToSet({ onPick }: { onPick: (pos: [number, number]) => void }) {
  useMapEvents({
    click(e) {
      onPick([e.latlng.lat, e.latlng.lng]);
    },
  });
  return null;
}

type Props = {
  destination: [number, number];
  driver?: [number, number];
  restaurant?: [number, number];
  height?: string;
  variant?: "light" | "dark";
};

export function DeliveryMap({ destination, driver, restaurant, height = "400px", variant = "dark" }: Props) {
  const url =
    variant === "dark"
      ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
      : "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png";

  const points = useMemo(
    () => [destination, ...(driver ? [driver] : []), ...(restaurant ? [restaurant] : [])] as [number, number][],
    [destination, driver, restaurant],
  );

  return (
    <MapContainer
      center={destination}
      zoom={14}
      style={{ height, width: "100%", borderRadius: "1rem" }}
      scrollWheelZoom={false}
    >
      <TileLayer attribution="&copy; OpenStreetMap, &copy; CARTO" url={url} />
      <Marker position={destination} icon={amberPin("🏠")} />
      {restaurant && <Marker position={restaurant} icon={amberPin("🍳")} />}
      {driver && <Marker position={driver} icon={amberPin("🛵", true)} />}
      {driver && (
        <Polyline positions={[driver, destination]} pathOptions={{ color: "#f59e0b", dashArray: "8 8", weight: 3, opacity: 0.7 }} />
      )}
      <FitBounds points={points} />
    </MapContainer>
  );
}

export function AddressPickerMap({
  position,
  onChange,
  height = "300px",
}: {
  position: [number, number];
  onChange: (pos: [number, number]) => void;
  height?: string;
}) {
  const [pos, setPos] = useState<[number, number]>(position);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (next: [number, number]) => {
    setPos(next);
    onChange(next);
  };

  const locate = () => {
    if (!("geolocation" in navigator)) {
      setError("Geolocation not supported");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        update([p.coords.latitude, p.coords.longitude]);
        setLocating(false);
      },
      (e) => {
        setError(e.message || "Unable to fetch location");
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 },
    );
  };

  return (
    <div className="relative">
      <MapContainer center={pos} zoom={16} style={{ height, width: "100%", borderRadius: "1rem" }} scrollWheelZoom>
        <TileLayer
          attribution="&copy; OpenStreetMap, &copy; CARTO"
          url="https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
        />
        <Recenter position={pos} />
        <ClickToSet onPick={update} />
        <Marker
          position={pos}
          draggable
          icon={amberPin("📍", true)}
          eventHandlers={{
            dragend: (e) => {
              const { lat, lng } = e.target.getLatLng();
              update([lat, lng]);
            },
          }}
        />
      </MapContainer>
      <button
        type="button"
        onClick={locate}
        disabled={locating}
        className="absolute z-[1000] bottom-3 right-3 inline-flex items-center gap-2 rounded-full bg-amber-gradient text-primary-foreground text-xs font-semibold px-3.5 h-9 shadow-glow hover:scale-105 active:scale-95 transition disabled:opacity-70"
      >
        {locating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LocateFixed className="h-3.5 w-3.5" />}
        {locating ? "Locating…" : "Use my location"}
      </button>
      {error && (
        <p className="absolute z-[1000] top-3 left-3 right-3 rounded-lg glass border border-border text-xs text-destructive px-3 py-2">
          {error}. Tap the map or drag the pin to set your address.
        </p>
      )}
    </div>
  );
}