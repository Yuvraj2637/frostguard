import type { WeatherDay } from "./types";

const WEATHER_CODE_LABELS: Record<number, string> = {
  0: "Clear sky",
  1: "Mostly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Foggy",
  48: "Freezing fog",
  51: "Light drizzle",
  61: "Light rain",
  63: "Moderate rain",
  71: "Light snow",
  73: "Moderate snow",
  75: "Heavy snow",
  95: "Storm",
};

function classifyDemand(minTempC: number): WeatherDay["heatingDemand"] {
  if (minTempC <= 4) return "Severe";
  if (minTempC <= 10) return "High";
  if (minTempC <= 16) return "Moderate";
  return "Low";
}

function buildFallbackForecast(city: string): WeatherDay[] {
  const baseMins = [6, 5, 4, 7, 8, 5, 3];
  const baseMaxs = [16, 15, 13, 17, 18, 14, 12];
  const conditions = [
    "Clear & chilly",
    "Morning fog",
    "Cold wave",
    "Partly cloudy",
    "Clear sky",
    "Cold breeze",
    "Frosty night",
  ];
  const today = new Date();
  const offset = city.toLowerCase().includes("shimla") || city.toLowerCase().includes("manali") ? -6 : 0;

  return baseMins.map((min, idx) => {
    const d = new Date(today);
    d.setDate(today.getDate() + idx);
    const minT = min + offset;
    const maxT = baseMaxs[idx] + offset;
    return {
      date: d.toISOString().slice(0, 10),
      minTempC: minT,
      maxTempC: maxT,
      condition: conditions[idx],
      heatingDemand: classifyDemand(minT),
    };
  });
}

export async function fetchSevenDayWeather(city: string): Promise<{
  resolvedCity: string;
  days: WeatherDay[];
  source: "open-meteo" | "fallback";
}> {
  const cleanCity = city.trim() || "New Delhi";

  try {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      cleanCity
    )}&count=1&language=en&format=json`;
    const geoRes = await fetch(geoUrl, { signal: AbortSignal.timeout(4500) });
    if (!geoRes.ok) throw new Error("Geocoding failed");
    const geoJson = (await geoRes.json()) as {
      results?: Array<{ latitude: number; longitude: number; name: string; country?: string }>;
    };

    const place = geoJson.results?.[0];
    if (!place) throw new Error("City not found");

    const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&daily=temperature_2m_max,temperature_2m_min,weathercode&timezone=auto&forecast_days=7`;
    const wxRes = await fetch(forecastUrl, { signal: AbortSignal.timeout(4500) });
    if (!wxRes.ok) throw new Error("Forecast failed");

    const wxJson = (await wxRes.json()) as {
      daily?: {
        time: string[];
        temperature_2m_min: number[];
        temperature_2m_max: number[];
        weathercode: number[];
      };
    };

    if (!wxJson.daily?.time?.length) throw new Error("Empty forecast");

    const days: WeatherDay[] = wxJson.daily.time.map((date, i) => {
      const minT = Math.round(wxJson.daily!.temperature_2m_min[i]);
      const maxT = Math.round(wxJson.daily!.temperature_2m_max[i]);
      const code = wxJson.daily!.weathercode[i] ?? 0;
      return {
        date,
        minTempC: minT,
        maxTempC: maxT,
        condition: WEATHER_CODE_LABELS[code] || "Chilly",
        heatingDemand: classifyDemand(minT),
      };
    });

    return {
      resolvedCity: place.country ? `${place.name}, ${place.country}` : place.name,
      days,
      source: "open-meteo",
    };
  } catch {
    return {
      resolvedCity: cleanCity,
      days: buildFallbackForecast(cleanCity),
      source: "fallback",
    };
  }
}
