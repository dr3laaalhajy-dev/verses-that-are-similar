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

            <div
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#faf8f2] dark:bg-obsidian-850 border-[0.5px] border-[#e7e0cc] dark:border-regalGold-500/20 text-[#57534e] dark:text-regalGold-300 text-[11px] sm:text-xs font-medium"
              title="اتجاه القبلة المشرفة"
            >
              <Compass className="w-3.5 h-3.5 text-[#065f46] dark:text-holyEmerald-400 shrink-0" aria-hidden="true" />
              <span>{qiblaAngle}° القِبلَة</span>
            </div>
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
        <div className="flex flex-row items-center justify-between gap-2.5 py-0.5 flex-wrap sm:flex-nowrap">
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
                  initial={{ scale: 0.95, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.95, opacity: 0 }}
                  className="bg-white dark:bg-slate-900 rounded-3xl md:rounded-[2.5rem] p-5 sm:p-7 max-w-lg w-full shadow-2xl relative text-right border border-emerald-100 dark:border-slate-800 max-h-[90vh] overflow-y-auto flex flex-col my-auto"
                >
                  {/* Close Button */}
                  <button
                    onClick={() => setIsSettingsOpen(false)}
                    className="absolute top-4 left-4 p-2 text-slate-400 hover:text-red-500 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>

                  <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-950/50 rounded-2xl flex items-center justify-center mx-auto mb-3 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-800/40">
                    <Sliders className="w-6 h-6" />
                  </div>

                  <h2 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white text-center mb-1">
                    إعدادات مواقيت الصلاة
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 text-center mb-5 font-medium">
                    اختر مدينتك واضبط مواعيد الصلوات يدوياً بدقة تامة
                  </p>

                  {/* Scrollable Modal Content */}
                  <div className="flex-1 overflow-y-auto space-y-4 pr-1 pl-1">
                    {/* 1. Country & City Selection */}
                    <div className="bg-slate-50/80 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200/70 dark:border-slate-700/60 space-y-3">
                      <h4 className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-2">
                        <Globe className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        <span>اختيار الدولة والمدينة</span>
                      </h4>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {/* Country Selector */}
                        <div>
                          <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1.5">الدولة:</label>
                          <select
                            value={tempCountry}
                            onChange={(e) => handleCountryChange(e.target.value)}
                            className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-slate-200 text-xs focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all cursor-pointer"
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
                          <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400 block mb-1.5">المدينة / المنطقة:</label>
                          <select
                            value={tempCity}
                            onChange={(e) => handleCityChange(e.target.value)}
                            className="w-full p-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-slate-200 text-xs focus:ring-2 focus:ring-emerald-500/20 outline-none transition-all cursor-pointer"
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

                    {/* 2. Customizable Prayer Times */}
                    <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-emerald-100 dark:border-slate-700/60 shadow-xs space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="text-xs font-black text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                            <Clock className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                            <span>مواعيد الصلوات (تعديل يدوي)</span>
                          </h4>
                          <span className="text-[10px] text-slate-400 font-medium">
                            انقر على أي وقت لتعديله بحسب توقيتك المحلي
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={handleResetToCityDefaults}
                          className="flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100/80 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                          title="استعادة أوقات المدينة الافتراضية"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>توقيت المدينة</span>
                        </button>
                      </div>

                      {/* 5 Prayers Inputs Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                        {(['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'] as const).map((key) => (
                          <div
                            key={key}
                            className="flex items-center justify-between p-2.5 bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/60 rounded-xl hover:border-emerald-300 transition-colors"
                          >
                            <span className="text-xs font-bold text-slate-700 dark:text-slate-300">{prayerNamesAr[key]}</span>
                            <input
                              type="time"
                              value={tempTimes[key] || '00:00'}
                              onChange={(e) => {
                                const newTime = e.target.value;
                                setTempTimes((prev) => ({ ...prev, [key]: newTime }));
                              }}
                              className="font-mono font-bold text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-slate-800 dark:text-slate-200 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 cursor-pointer"
                            />
                          </div>
                        ))}
                      </div>
                    </div>

                    {feedbackMsg && (
                      <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/40 rounded-xl text-xs font-bold text-emerald-800 dark:text-emerald-300 leading-relaxed flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span>{feedbackMsg}</span>
                      </div>
                    )}
                  </div>

                  {/* Modal Footer Actions */}
                  <div className="mt-5 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleSaveSettings}
                      className="flex-1 py-3 bg-emerald-700 hover:bg-emerald-800 active:scale-98 text-white rounded-xl font-black text-sm transition-all shadow-md shadow-emerald-700/20 cursor-pointer"
                    >
                      حفظ التغييرات وتطبيق
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsSettingsOpen(false)}
                      className="py-3 px-5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold text-sm transition-all cursor-pointer"
                    >
                      إلغاء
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
