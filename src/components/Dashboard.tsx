import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { MapPin, Bell, Settings, X, RotateCcw, Globe, Sliders, CheckCircle2, Clock, Compass } from 'lucide-react';
import * as adhan from 'adhan';
import {
  PRAYER_COUNTRIES,
  CountryData,
  CityData,
  PrayerTimesDict,
  calculateTimesForCoordinates
} from '../data/prayerCities';
import { useBackLayer } from '../lib/backLayers';
import { useHandheld } from '../hooks/useHandheld';
import { QiblaButton } from './qibla/QiblaButton';
import { QiblaCompass } from './qibla/QiblaCompass';

interface DashboardProps {
  streakCount: number;
  onNextPrayerMessage?: string;
  className?: string;
}

const prayerNamesAr: Record<string, string> = {
  Fajr: 'الفجر',
  Dhuhr: 'الظهر',
  Asr: 'العصر',
  Maghrib: 'المغرب',
  Isha: 'العشاء'
};

const DEFAULT_TIMES: PrayerTimesDict = {
  Fajr: '04:30',
  Dhuhr: '12:00',
  Asr: '15:20',
  Maghrib: '18:00',
  Isha: '19:20'
};

const Dashboard: React.FC<DashboardProps> = ({ className = '' }) => {
  // Selected Country & City
  const [selectedCountryName, setSelectedCountryName] = useState<string>(() => {
    return localStorage.getItem('quran_manual_country') || 'مصر';
  });
  const [selectedCityName, setSelectedCityName] = useState<string>(() => {
    return localStorage.getItem('quran_manual_city') || 'القاهرة';
  });

  // Display location name
  const [locationName, setLocationName] = useState<string>(() => {
    return localStorage.getItem('quran_user_location_name') || 'القاهرة، مصر';
  });

  // Active prayer times
  const [prayerTimes, setPrayerTimes] = useState<PrayerTimesDict>(() => {
    const saved = localStorage.getItem('quran_custom_prayer_times');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        // fallback
      }
    }
    return DEFAULT_TIMES;
  });

  const [nextPrayer, setNextPrayer] = useState<{ name: string; key: string; time: string; timeLeft: string } | null>(null);

  // Qibla Direction Angle
  const qiblaAngle = useMemo(() => {
    try {
      const country = PRAYER_COUNTRIES.find((c) => c.name === selectedCountryName) || PRAYER_COUNTRIES[0];
      const city = country?.cities.find((c) => c.name === selectedCityName) || country?.cities[0];
      if (city && typeof city.lat === 'number' && typeof city.lng === 'number') {
        const q = adhan.Qibla(new adhan.Coordinates(city.lat, city.lng));
        return Math.round(q);
      }
    } catch (e) {
      console.error("Error computing Qibla angle:", e);
    }
    return 136;
  }, [selectedCountryName, selectedCityName]);

  const handheld = useHandheld();
  const [isQiblaOpen, setIsQiblaOpen] = useState(false);
  const closeQibla = useCallback(() => setIsQiblaOpen(false), []);
  // The first city of the app is no one's place: the compass asks instead.
  const chosenCity = localStorage.getItem('quran_manual_city')
    ? PRAYER_COUNTRIES.find((c) => c.name === selectedCountryName)?.cities.find((c) => c.name === selectedCityName) ?? null
    : null;

  // Settings Modal state
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  // Body scroll lock when prayer times settings modal is open
  useEffect(() => {
    if (isSettingsOpen) {
      document.body.classList.add('overflow-hidden');
    } else {
      document.body.classList.remove('overflow-hidden');
    }
    return () => {
      document.body.classList.remove('overflow-hidden');
    };
  }, [isSettingsOpen]);
  const [tempCountry, setTempCountry] = useState(selectedCountryName);
  const [tempCity, setTempCity] = useState(selectedCityName);
  const [tempTimes, setTempTimes] = useState<PrayerTimesDict>(prayerTimes);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Current Country & City data in modal
  const currentCountryData = useMemo<CountryData>(() => {
    return PRAYER_COUNTRIES.find((c) => c.name === tempCountry) || PRAYER_COUNTRIES[0];
  }, [tempCountry]);

  const currentCityData = useMemo<CityData>(() => {
    return (
      currentCountryData.cities.find((city) => city.name === tempCity) ||
      currentCountryData.cities[0]
    );
  }, [currentCountryData, tempCity]);

  // Helper to compute default times for a city
  const getDefaultTimesForCity = useCallback((city: CityData): PrayerTimesDict => {
    return calculateTimesForCoordinates(city.lat, city.lng, city.method);
  }, []);

  // Country change handler
  const handleCountryChange = (countryName: string) => {
    setTempCountry(countryName);
    const country = PRAYER_COUNTRIES.find((c) => c.name === countryName);
    if (country && country.cities.length > 0) {
      const firstCity = country.cities.find(c => c.name === country.defaultCity) || country.cities[0];
      setTempCity(firstCity.name);
      const computed = getDefaultTimesForCity(firstCity);
      setTempTimes(computed);
    }
  };

  // City change handler
  const handleCityChange = (cityName: string) => {
    setTempCity(cityName);
    const city = currentCountryData.cities.find((c) => c.name === cityName);
    if (city) {
      const computed = getDefaultTimesForCity(city);
      setTempTimes(computed);
    }
  };

  // Reset to current city defaults
  const handleResetToCityDefaults = () => {
    if (currentCityData) {
      const computed = getDefaultTimesForCity(currentCityData);
      setTempTimes(computed);
      setFeedbackMsg('تمت استعادة أوقات المدينة الافتراضية بنجاح');
      setTimeout(() => setFeedbackMsg(null), 3000);
    }
  };

  // On mount: ensure initial times are calculated if none saved
  useEffect(() => {
    const savedTimesStr = localStorage.getItem('quran_custom_prayer_times');
    if (!savedTimesStr) {
      const eg = PRAYER_COUNTRIES.find(c => c.name === selectedCountryName) || PRAYER_COUNTRIES[0];
      const city = eg.cities.find(c => c.name === selectedCityName) || eg.cities[0];
      const computed = calculateTimesForCoordinates(city.lat, city.lng, city.method);
      setPrayerTimes(computed);
      localStorage.setItem('quran_custom_prayer_times', JSON.stringify(computed));
    }
  }, [selectedCountryName, selectedCityName]);

  // Open modal & sync temporary states
  const handleOpenSettings = () => {
    setTempCountry(selectedCountryName);
    setTempCity(selectedCityName);
    setTempTimes({ ...prayerTimes });
    setFeedbackMsg(null);
    setIsSettingsOpen(true);
  };

  // Save changes
  const handleSaveSettings = () => {
    setSelectedCountryName(tempCountry);
    setSelectedCityName(tempCity);
    const newLocName = `${tempCity}، ${tempCountry}`;
    setLocationName(newLocName);
    setPrayerTimes(tempTimes);

    localStorage.setItem('quran_manual_country', tempCountry);
    localStorage.setItem('quran_manual_city', tempCity);
    localStorage.setItem('quran_user_location_name', newLocName);
    localStorage.setItem('quran_custom_prayer_times', JSON.stringify(tempTimes));

    const city = currentCountryData.cities.find((c) => c.name === tempCity);
    if (city) {
      localStorage.setItem('quran_user_lat', city.lat.toString());
      localStorage.setItem('quran_user_lng', city.lng.toString());
    }

    setIsSettingsOpen(false);
  };

  // Countdown calculation based on current prayerTimes
  const calculateCountdown = useCallback(() => {
    if (!prayerTimes) return;

    const now = new Date();
    const prayers = [
      { key: 'Fajr', name: 'الفجر', time: prayerTimes.Fajr },
      { key: 'Dhuhr', name: 'الظهر', time: prayerTimes.Dhuhr },
      { key: 'Asr', name: 'العصر', time: prayerTimes.Asr },
      { key: 'Maghrib', name: 'المغرب', time: prayerTimes.Maghrib },
      { key: 'Isha', name: 'العشاء', time: prayerTimes.Isha },
    ];

    let targetPrayer: { key: string; name: string; time: string; targetDate: Date } | null = null;

    for (const p of prayers) {
      const [h, m] = (p?.time || '').split(':').map(Number);
      if (isNaN(h) || isNaN(m)) continue;
      const pDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m, 0);
      if (pDate.getTime() > now.getTime()) {
        targetPrayer = { ...p, targetDate: pDate };
        break;
      }
    }

    // If all today's prayers have passed, target tomorrow's Fajr
    if (!targetPrayer) {
      const [h, m] = (prayers[0]?.time || '').split(':').map(Number);
      const tomorrowFajr = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, h, m, 0);
      targetPrayer = { ...prayers[0], targetDate: tomorrowFajr };
    }

    const diff = Math.max(0, targetPrayer.targetDate.getTime() - now.getTime());
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
    const seconds = Math.floor((diff % (1000 * 60)) / 1000);

    setNextPrayer({
      key: targetPrayer.key,
      name: targetPrayer.name,
      time: targetPrayer.time,
      timeLeft: `${hours}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`
    });
  }, [prayerTimes]);

  useEffect(() => {
    calculateCountdown();
    const timer = setInterval(calculateCountdown, 1000);
    return () => clearInterval(timer);
  }, [calculateCountdown]);

  useEffect(() => {
    if (!isSettingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsSettingsOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSettingsOpen]);
  useBackLayer(isSettingsOpen, () => setIsSettingsOpen(false));

  return (
    <div className={`w-full relative ${className}`} dir="rtl">
      {/* Prayer Times Card (matched to Settings calm hairline card aesthetic) */}
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        className="w-full bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 p-3.5 rounded-[18px] relative flex flex-col justify-between"
      >
        {/* Top Header Bar: Location, Qibla & Settings Button */}
        <div className="flex items-center justify-between gap-2 pb-2.5 mb-2.5 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 flex-wrap sm:flex-nowrap">
          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="flex items-center gap-1.5 px-2.5 py-1 bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-300 rounded-lg text-[11px] sm:text-xs font-medium">
              <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-[140px] sm:max-w-none font-bold">{locationName}</span>
            </div>

            {/* A computer has no compass: there it is only a number to know, for the city beside it. */}
            {!handheld && (
              <div
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-300 text-xs font-medium"
                title="اتجاه القبلة المشرفة"
              >
                <Compass className="w-3.5 h-3.5 text-[#065f46] dark:text-holyEmerald-400 shrink-0" aria-hidden="true" />
                <span>{qiblaAngle}° القِبلَة</span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleOpenSettings}
            className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#faf8f2] hover:bg-[#f5f5f4] dark:bg-obsidian-850 dark:hover:bg-obsidian-800 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#065f46] dark:text-regalGold-200 rounded-xl font-medium text-[11px] sm:text-xs transition-colors active:scale-95 group cursor-pointer focus-visible:outline-2 focus-visible:outline-[#064e3b] focus-visible:outline-offset-2"
            title="إعدادات مواقيت الصلاة"
          >
            <Settings className="w-3.5 h-3.5 transition-transform duration-300 group-hover:rotate-90 shrink-0" aria-hidden="true" />
            <span>إعدادات المواقيت</span>
          </button>
        </div>

        {/* Main Next Prayer & Countdown Row */}
        <div className="flex flex-row items-center justify-between gap-2.5 py-0.5">
          <div className={handheld ? 'min-w-0 flex flex-col items-start gap-2.5' : 'contents'}>
          <div className="flex items-center gap-3">
            <div className="w-[34px] h-[34px] rounded-[10px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
              <Bell className="w-[18px] h-[18px]" aria-hidden="true" />
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-medium text-[#78716c] dark:text-regalGold-300/75">
                الصلاة القادمة:
              </span>
              <h3 className="text-sm sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 tracking-tight">
                {nextPrayer?.name || 'جاري الحساب...'}
              </h3>
              {nextPrayer?.time && (
                <span className="text-[11px] font-mono font-bold text-[#065f46] dark:text-holyEmerald-300 bg-[#d1fae5]/70 dark:bg-obsidian-850 px-2 py-0.5 rounded-lg tabular-nums">
                  {nextPrayer.time}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 bg-[#faf8f2] dark:bg-obsidian-850 px-3 py-1.5 rounded-xl border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 shrink-0">
            <span className="text-[10px] sm:text-[11px] font-medium text-[#78716c] dark:text-regalGold-300/75 shrink-0">
              متبقي للأذان:
            </span>
            <div className="text-sm sm:text-base font-bold text-[#064e3b] dark:text-regalGold-300 tabular-nums tracking-tight font-mono leading-none">
              {nextPrayer ? nextPrayer.timeLeft : '00:00:00'}
            </div>
          </div>
          </div>
          {handheld && <QiblaButton onOpen={() => setIsQiblaOpen(true)} />}
        </div>

        {/* Five Prayers Grid */}
        <div className="w-full mt-2.5 pt-2.5 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 grid grid-cols-5 gap-1.5">
          {prayerTimes &&
            Object.entries(prayerTimes).map(([key, time]) => {
              const isNext = nextPrayer?.key === key;
              return (
                <div
                  key={key}
                  className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-xl transition-colors ${
                    isNext
                      ? 'bg-[#064e3b] dark:bg-holyEmerald-700 text-white'
                      : 'bg-[#faf8f2] dark:bg-obsidian-850 text-[#1c1917] dark:text-regalGold-100 border-[0.5px] border-[#efeae0] dark:border-regalGold-500/15'
                  }`}
                >
                  <span
                    className={`text-[10px] font-medium truncate w-full text-center leading-tight ${
                      isNext ? 'text-[#d1fae5] dark:text-regalGold-200' : 'text-[#78716c] dark:text-regalGold-300/75'
                    }`}
                  >
                    {prayerNamesAr[key] || key}
                  </span>
                  <span
                    className={`text-[11px] sm:text-xs font-bold tabular-nums tracking-tight mt-0.5 font-mono ${
                      isNext ? 'text-white' : 'text-[#1c1917] dark:text-regalGold-100'
                    }`}
                  >
                    {time}
                  </span>
                  {isNext && (
                    <span className="mt-0.5 text-[8px] bg-[#fef3c7] text-[#92400e] font-bold px-1.5 rounded-md">
                      القادمة
                    </span>
                  )}
                </div>
              );
            })}
        </div>
      </motion.div>

      {isQiblaOpen && (
        <QiblaCompass
          city={chosenCity}
          onChooseCity={() => { closeQibla(); handleOpenSettings(); }}
          onClose={closeQibla}
        />
      )}

      {/* Settings Modal - Direct Manual City & Time Customization (Rendered via Portal to break free of parent transforms) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isSettingsOpen && (
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) setIsSettingsOpen(false);
                }}
                className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
              >
                <motion.div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="prayer-settings-modal-title"
                  initial={{ scale: 0.96, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.96, opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  dir="rtl"
                  className="bg-white dark:bg-obsidian-900 rounded-[20px] p-5 sm:p-6 max-w-md w-full border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 shadow-xl relative text-right max-h-[90vh] overflow-y-auto flex flex-col my-auto"
                >
                  {/* Close Button */}
                  <button
                    type="button"
                    onClick={() => setIsSettingsOpen(false)}
                    aria-label="إغلاق إعدادات المواقيت"
                    className="absolute top-3.5 left-3.5 w-8 h-8 flex items-center justify-center text-[#78716c] hover:text-[#1c1917] dark:hover:text-regalGold-100 rounded-full hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>

                  {/* Settings-style Modal Header */}
                  <div className="flex items-center gap-3 pb-3.5 mb-4 border-b-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 pl-8">
                    <div className="w-10 h-10 rounded-[12px] bg-[#d1fae5] dark:bg-holyEmerald-500/15 text-[#065f46] dark:text-holyEmerald-400 flex items-center justify-center shrink-0">
                      <Sliders className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <h2
                        id="prayer-settings-modal-title"
                        className="text-[15px] sm:text-base font-bold text-[#1c1917] dark:text-regalGold-100 truncate"
                      >
                        إعدادات مواقيت الصلاة
                      </h2>
                      <p className="text-[11px] sm:text-xs text-[#78716c] dark:text-regalGold-300/75 mt-0.5">
                        اختر مدينتك واضبط مواعيد الصلوات يدوياً
                      </p>
                    </div>
                  </div>

                  {/* Scrollable Modal Content */}
                  <div className="flex-1 overflow-y-auto space-y-3.5">
                    {/* 1. Country & City Selection (Settings Grouped Card) */}
                    <div>
                      <div className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 mb-1.5 mx-1 flex items-center gap-1.5">
                        <Globe className="w-3.5 h-3.5 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />
                        <span>اختيار الدولة والمدينة</span>
                      </div>
                      <div className="bg-[#faf8f2] dark:bg-obsidian-850 p-3.5 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        {/* Country Selector */}
                        <div>
                          <label
                            htmlFor="prayer-country-select"
                            className="text-[11px] font-bold text-[#57534e] dark:text-regalGold-300/80 block mb-1"
                          >
                            الدولة
                          </label>
                          <select
                            id="prayer-country-select"
                            value={tempCountry}
                            onChange={(e) => handleCountryChange(e.target.value)}
                            className="w-full px-3 py-2.5 bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl font-bold text-[#1c1917] dark:text-regalGold-100 text-xs focus:border-[#064e3b] dark:focus:border-holyEmerald-400 outline-none transition-colors cursor-pointer"
                          >
                            {PRAYER_COUNTRIES.map((country) => (
                              <option key={country.name} value={country.name}>
                                {country.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* City Selector */}
                        <div>
                          <label
                            htmlFor="prayer-city-select"
                            className="text-[11px] font-bold text-[#57534e] dark:text-regalGold-300/80 block mb-1"
                          >
                            المدينة / المنطقة
                          </label>
                          <select
                            id="prayer-city-select"
                            value={tempCity}
                            onChange={(e) => handleCityChange(e.target.value)}
                            className="w-full px-3 py-2.5 bg-white dark:bg-obsidian-900 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl font-bold text-[#1c1917] dark:text-regalGold-100 text-xs focus:border-[#064e3b] dark:focus:border-holyEmerald-400 outline-none transition-colors cursor-pointer"
                          >
                            {currentCountryData.cities.map((city) => (
                              <option key={city.name} value={city.name}>
                                {city.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    {/* 2. Customizable Prayer Times (Settings Grouped Rows) */}
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1.5 mx-1">
                        <div className="text-[11px] text-[#78716c] dark:text-regalGold-300/75 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-[#065f46] dark:text-holyEmerald-400" aria-hidden="true" />
                          <span>مواعيد الصلوات (تعديل يدوي)</span>
                        </div>
                        <button
                          type="button"
                          onClick={handleResetToCityDefaults}
                          className="flex items-center gap-1 text-[11px] font-bold text-[#065f46] dark:text-holyEmerald-300 bg-[#d1fae5]/75 hover:bg-[#d1fae5] dark:bg-holyEmerald-500/15 dark:hover:bg-holyEmerald-500/25 border-[0.5px] border-[#a7f3d0] dark:border-holyEmerald-500/30 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                          title="استعادة أوقات المدينة الافتراضية"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>توقيت المدينة</span>
                        </button>
                      </div>

                      <div className="bg-white dark:bg-obsidian-900 rounded-[16px] border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 overflow-hidden divide-y-[0.5px] divide-[#efeae0] dark:divide-regalGold-500/15">
                        {(['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'] as const).map((key) => (
                          <label
                            key={key}
                            htmlFor={`prayer-time-${key}`}
                            className="flex items-center justify-between px-3.5 py-2.5 hover:bg-[#faf8f2] dark:hover:bg-obsidian-850 transition-colors cursor-pointer"
                          >
                            <span className="text-[13px] font-medium text-[#1c1917] dark:text-regalGold-100">
                              {prayerNamesAr[key]}
                            </span>
                            <input
                              id={`prayer-time-${key}`}
                              type="time"
                              value={tempTimes[key] || '00:00'}
                              onChange={(e) => {
                                const newTime = e.target.value;
                                setTempTimes((prev) => ({ ...prev, [key]: newTime }));
                              }}
                              className="font-mono font-bold text-xs bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 rounded-xl px-2.5 py-1.5 text-[#064e3b] dark:text-holyEmerald-300 focus:outline-none focus:border-[#064e3b] dark:focus:border-holyEmerald-400 cursor-pointer tabular-nums"
                            />
                          </label>
                        ))}
                      </div>
                    </div>

                    {feedbackMsg && (
                      <div
                        role="status"
                        className="p-3 bg-[#d1fae5]/70 dark:bg-holyEmerald-500/15 border-[0.5px] border-[#a7f3d0] dark:border-holyEmerald-500/30 rounded-xl text-xs font-bold text-[#065f46] dark:text-holyEmerald-300 leading-relaxed flex items-center gap-2"
                      >
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>{feedbackMsg}</span>
                      </div>
                    )}
                  </div>

                  {/* Modal Footer Actions */}
                  <div className="mt-4 pt-3.5 border-t-[0.5px] border-[#efeae0] dark:border-regalGold-500/15 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setIsSettingsOpen(false)}
                      className="py-2.5 px-4 bg-[#faf8f2] hover:bg-[#f5f5f4] dark:bg-obsidian-850 dark:hover:bg-obsidian-800 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-200 rounded-xl font-bold text-xs sm:text-[13px] transition-colors cursor-pointer"
                    >
                      إلغاء
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveSettings}
                      className="py-2.5 px-4 bg-[#064e3b] hover:bg-[#053f30] dark:bg-holyEmerald-600 dark:hover:bg-holyEmerald-500 active:scale-[0.98] text-white rounded-xl font-bold text-xs sm:text-[13px] transition-all cursor-pointer"
                    >
                      حفظ وتطبيق
                    </button>
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};

export default Dashboard;
