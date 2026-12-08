import type { WeatherSummary } from '@family-os/shared';
import { getHouseholdSettings, getRawSetting, setRawSetting } from '../db/database.js';

const WMO_LABELS: Record<number, string> = {
  0: 'Clear Sky',
  1: 'Mostly Clear',
  2: 'Partly Cloudy',
  3: 'Overcast',
  45: 'Foggy',
  48: 'Rime Fog',
  51: 'Light Drizzle',
  53: 'Moderate Drizzle',
  55: 'Dense Drizzle',
  61: 'Slight Rain',
  63: 'Moderate Rain',
  65: 'Heavy Rain',
  71: 'Light Snow',
  73: 'Moderate Snow',
  75: 'Heavy Snow',
  80: 'Rain Showers',
  81: 'Moderate Showers',
  82: 'Heavy Showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm & Hail',
  99: 'Severe Thunderstorm',
};

export function wmoToLabel(code: number): string {
  return WMO_LABELS[code] || 'Cloudy';
}

let memoryCache: { key: string; expiresAt: number; data: WeatherSummary } | null = null;

export async function searchLocations(query: string): Promise<
  { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[]
> {
  if (!query.trim()) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query.trim())}&count=6&language=en&format=json`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Geocoding failed (${res.status})`);
  const data = (await res.json()) as {
    results?: { name: string; admin1?: string; country?: string; latitude: number; longitude: number }[];
  };
  return data.results ?? [];
}

export async function getWeatherSummary(forceRefresh = false): Promise<WeatherSummary> {
  const s = getHouseholdSettings();
  const cacheKey = `${s.weatherLat.toFixed(3)},${s.weatherLon.toFixed(3)},${s.weatherUnit}`;

  if (!forceRefresh && memoryCache && memoryCache.key === cacheKey && memoryCache.expiresAt > Date.now()) {
    return memoryCache.data;
  }

  try {
    const tempUnit = s.weatherUnit === 'celsius' ? 'celsius' : 'fahrenheit';
    const windUnit = s.weatherUnit === 'celsius' ? 'kmh' : 'mph';
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${s.weatherLat}&longitude=${s.weatherLon}` +
      `&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m` +
      `&hourly=temperature_2m,weather_code,precipitation_probability` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max` +
      `&temperature_unit=${tempUnit}&wind_speed_unit=${windUnit}&timezone=auto&forecast_days=7`;

    const res = await fetch(url, { signal: AbortSignal.timeout(12_000) });
    if (!res.ok) throw new Error(`Open-Meteo returned ${res.status}`);
    const raw = (await res.json()) as {
      current: {
        temperature_2m: number;
        apparent_temperature: number;
        relative_humidity_2m: number;
        weather_code: number;
        wind_speed_10m: number;
      };
      hourly: {
        time: string[];
        temperature_2m: number[];
        weather_code: number[];
        precipitation_probability: number[];
      };
      daily: {
        time: string[];
        weather_code: number[];
        temperature_2m_max: number[];
        temperature_2m_min: number[];
        sunrise: string[];
        sunset: string[];
        precipitation_probability_max: number[];
      };
    };

    const nowMs = Date.now();
    const hourlySlice: WeatherSummary['hourly'] = [];
    for (let i = 0; i < raw.hourly.time.length && hourlySlice.length < 12; i++) {
      const tMs = new Date(raw.hourly.time[i]).getTime();
      if (tMs >= nowMs - 3600_000) {
        hourlySlice.push({
          time: raw.hourly.time[i],
          temp: Math.round(raw.hourly.temperature_2m[i]),
          code: raw.hourly.weather_code[i],
          precipProb: raw.hourly.precipitation_probability?.[i] ?? 0,
        });
      }
    }

    const dailySlice: WeatherSummary['daily'] = raw.daily.time.map((date, idx) => ({
      date,
      high: Math.round(raw.daily.temperature_2m_max[idx]),
      low: Math.round(raw.daily.temperature_2m_min[idx]),
      code: raw.daily.weather_code[idx],
      label: wmoToLabel(raw.daily.weather_code[idx]),
      precipProb: raw.daily.precipitation_probability_max?.[idx] ?? 0,
    }));

    const summary: WeatherSummary = {
      locationName: s.weatherCity,
      latitude: s.weatherLat,
      longitude: s.weatherLon,
      temperature: Math.round(raw.current.temperature_2m),
      feelsLike: Math.round(raw.current.apparent_temperature),
      unit: s.weatherUnit,
      conditionCode: raw.current.weather_code,
      conditionLabel: wmoToLabel(raw.current.weather_code),
      high: dailySlice[0]?.high ?? Math.round(raw.current.temperature_2m),
      low: dailySlice[0]?.low ?? Math.round(raw.current.temperature_2m),
      humidity: Math.round(raw.current.relative_humidity_2m),
      windSpeed: Math.round(raw.current.wind_speed_10m),
      sunrise: raw.daily.sunrise?.[0] ?? '',
      sunset: raw.daily.sunset?.[0] ?? '',
      hourly: hourlySlice,
      daily: dailySlice,
      fetchedAt: new Date().toISOString(),
    };

    memoryCache = { key: cacheKey, expiresAt: Date.now() + 15 * 60_000, data: summary };
    setRawSetting('weather_last_cache_json', JSON.stringify(summary));
    return summary;
  } catch (err) {
    const fallback = getRawSetting('weather_last_cache_json');
    if (fallback) {
      return JSON.parse(fallback) as WeatherSummary;
    }
    throw err;
  }
}
