import { computed, ref } from 'vue'
import { API_BASE_URL, clearApiCache } from '@/api/client'
import { translate } from '@/i18n'
import { getAdminHeaders } from './adminShared'

// --- Stan Scrapera Sesji & Wyników ---
const isScraping = ref(false)
const isStoppingScraper = ref(false)
const scrapeStatus = ref<any>(null)
const scrapeMessage = ref<string | null>(null)
const scrapeResult = ref<any>(null)
let scrapePollTimer: ReturnType<typeof setInterval> | null = null

// --- Stan Wzbogacania Pogodą ---
const weatherStatus = ref<any>(null)
const isEnrichingWeather = ref(false)
const isLoadingWeatherStatus = ref(false)
const isStoppingWeather = ref(false)
const weatherMessage = ref<string | null>(null)
let weatherPollTimer: ReturnType<typeof setInterval> | null = null

// --- Stan Nocnego Scrapowania ---
const nightlyStatus = ref<any>(null)
const isNightlyScraping = ref(false)
const isStoppingNightly = ref(false)
const isLoadingNightlyStatus = ref(false)
const nightlyMessage = ref<string | null>(null)
let nightlyPollTimer: ReturnType<typeof setInterval> | null = null

// --- Stan Ekstrakcji PDF (Treningi) ---
const isPdfScraping = ref(false)
const isStoppingPdf = ref(false)
const pdfStatus = ref<any>(null)
const pdfMessage = ref<string | null>(null)
const pdfScrapeResult = ref<any>(null)
let pdfPollTimer: ReturnType<typeof setInterval> | null = null

// Sygnały odświeżenia dla zakładek po zakończeniu zadań w tle
const seasonsRefreshTick = ref(0)
const reviewRefreshTick = ref(0)
const pendingReviewsHint = ref(0)

const hasActiveBackgroundProcess = computed(
  () => isScraping.value || isNightlyScraping.value || isEnrichingWeather.value || isPdfScraping.value,
)

const stopScrapePolling = () => {
  if (scrapePollTimer) {
    clearInterval(scrapePollTimer)
    scrapePollTimer = null
  }
}

const stopWeatherPolling = () => {
  if (weatherPollTimer) {
    clearInterval(weatherPollTimer)
    weatherPollTimer = null
  }
}

const stopNightlyPolling = () => {
  if (nightlyPollTimer) {
    clearInterval(nightlyPollTimer)
    nightlyPollTimer = null
  }
}

const stopPdfPolling = () => {
  if (pdfPollTimer) {
    clearInterval(pdfPollTimer)
    pdfPollTimer = null
  }
}

const startScrapePolling = () => {
  stopScrapePolling()
  scrapePollTimer = setInterval(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/admin/refresh-results/status`, {
        headers: getAdminHeaders(),
      })
      if (res.ok) {
        const data = await res.json()
        scrapeStatus.value = data
        isScraping.value = Boolean(data.is_running)
        if (!isScraping.value) {
          stopScrapePolling()
          scrapeResult.value = data.stats || null
          scrapeMessage.value = data.last_message || translate('admin.msgScrapeDone')
          clearApiCache('/stats/')
          seasonsRefreshTick.value += 1
          const sentToReview = Number(data.stats?.sent_to_review ?? data.sent_to_review ?? 0)
          if (sentToReview > 0) {
            pendingReviewsHint.value += sentToReview
          }
          reviewRefreshTick.value += 1
          await loadWeatherStatus()
        }
      }
    } catch (e) {
      console.error('Błąd odpytywania statusu scrapera:', e)
    }
  }, 1500)
}

const loadScrapeStatus = async () => {
  try {
    const res = await fetch(`${API_BASE_URL}/admin/refresh-results/status`, {
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      const data = await res.json()
      scrapeStatus.value = data
      isScraping.value = Boolean(data.is_running)
      if (isScraping.value && !scrapePollTimer) {
        startScrapePolling()
      } else if (!isScraping.value && scrapePollTimer) {
        stopScrapePolling()
      }
    }
  } catch (e) {
    console.error('Błąd pobierania statusu scrapera:', e)
  }
}

const triggerStopScraper = async () => {
  if (isStoppingScraper.value) return
  isStoppingScraper.value = true
  if (scrapeStatus.value) {
    scrapeStatus.value.stop_requested = true
  }
  try {
    const res = await fetch(`${API_BASE_URL}/admin/refresh-results/stop`, {
      method: 'POST',
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      scrapeMessage.value = translate('admin.msgScrapeStopSent')
    }
  } catch (e) {
    console.error('Błąd zatrzymywania scrapera:', e)
  } finally {
    setTimeout(() => {
      isStoppingScraper.value = false
    }, 2500)
  }
}

const startWeatherPolling = () => {
  stopWeatherPolling()
  weatherPollTimer = setInterval(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/admin/weather-status`, {
        headers: getAdminHeaders(),
      })
      if (res.ok) {
        const data = await res.json()
        weatherStatus.value = data
        isEnrichingWeather.value = Boolean(data.status?.is_running)
        if (!isEnrichingWeather.value) {
          stopWeatherPolling()
          weatherMessage.value = translate('admin.msgWeatherDone')
          setTimeout(() => {
            weatherMessage.value = null
          }, 6000)
        }
      }
    } catch (e) {
      console.error(e)
    }
  }, 2500)
}

const loadWeatherStatus = async () => {
  isLoadingWeatherStatus.value = true
  try {
    const res = await fetch(`${API_BASE_URL}/admin/weather-status`, {
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      const data = await res.json()
      weatherStatus.value = data
      isEnrichingWeather.value = Boolean(data.status?.is_running)
      if (isEnrichingWeather.value && !weatherPollTimer) {
        startWeatherPolling()
      } else if (!isEnrichingWeather.value && weatherPollTimer) {
        stopWeatherPolling()
      }
    }
  } catch (e) {
    console.error('Błąd pobierania statusu pogody:', e)
  } finally {
    isLoadingWeatherStatus.value = false
  }
}

const triggerStopWeatherEnrichment = async () => {
  if (isStoppingWeather.value) return
  isStoppingWeather.value = true
  if (weatherStatus.value?.status) {
    weatherStatus.value.status.stop_requested = true
  }
  try {
    const res = await fetch(`${API_BASE_URL}/admin/enrich-weather/stop`, {
      method: 'POST',
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      weatherMessage.value = translate('admin.msgWeatherStopSent')
    }
  } catch (e) {
    console.error('Błąd zatrzymywania enrichera:', e)
  } finally {
    setTimeout(() => {
      isStoppingWeather.value = false
    }, 2500)
  }
}

const startNightlyPolling = () => {
  stopNightlyPolling()
  nightlyPollTimer = setInterval(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/admin/nightly-scrape/status`, {
        headers: getAdminHeaders(),
      })
      if (res.ok) {
        const data = await res.json()
        nightlyStatus.value = data
        isNightlyScraping.value = Boolean(data.is_running)
        if (!isNightlyScraping.value) {
          stopNightlyPolling()
          clearApiCache('/stats/')
          seasonsRefreshTick.value += 1
          await loadWeatherStatus()
          nightlyMessage.value = translate('admin.msgNightlyDone')
          setTimeout(() => {
            nightlyMessage.value = null
          }, 6000)
        }
      }
    } catch (e) {
      console.error(e)
    }
  }, 3000)
}

const loadNightlyStatus = async () => {
  isLoadingNightlyStatus.value = true
  try {
    const res = await fetch(`${API_BASE_URL}/admin/nightly-scrape/status`, {
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      const data = await res.json()
      nightlyStatus.value = data
      isNightlyScraping.value = Boolean(data.is_running)
      if (isNightlyScraping.value && !nightlyPollTimer) {
        startNightlyPolling()
      } else if (!isNightlyScraping.value && nightlyPollTimer) {
        stopNightlyPolling()
      }
    }
  } catch (e) {
    console.error('Błąd pobierania statusu nocnego scrapowania:', e)
  } finally {
    isLoadingNightlyStatus.value = false
  }
}

const triggerStopNightlyScrape = async () => {
  if (isStoppingNightly.value) return
  isStoppingNightly.value = true
  if (nightlyStatus.value) {
    nightlyStatus.value.stop_requested = true
  }
  try {
    const res = await fetch(`${API_BASE_URL}/admin/nightly-scrape/stop`, {
      method: 'POST',
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      nightlyMessage.value = translate('admin.msgNightlyStopSent')
    }
  } catch (e) {
    console.error('Błąd zatrzymywania nocnego przetwarzania:', e)
  } finally {
    setTimeout(() => {
      isStoppingNightly.value = false
    }, 2500)
  }
}

const startPdfPolling = () => {
  stopPdfPolling()
  pdfPollTimer = setInterval(async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/admin/refresh-trainings/status`, {
        headers: getAdminHeaders(),
      })
      if (res.ok) {
        const data = await res.json()
        pdfStatus.value = data
        const stillRunning = Boolean(data.is_running)
        isPdfScraping.value = stillRunning
        if (!stillRunning) {
          stopPdfPolling()
          isStoppingPdf.value = false
          if (data.last_result) {
            pdfScrapeResult.value = data.last_result
          }
          pdfMessage.value = data.last_message || translate('admin.msgPdfDone')
          clearApiCache('/stats/')
          seasonsRefreshTick.value += 1
          const savedToReview = Number(data.saved_to_review ?? data.last_result?.saved_to_review ?? 0)
          if (savedToReview > 0) {
            pendingReviewsHint.value += savedToReview
          }
          reviewRefreshTick.value += 1
        }
      }
    } catch (e) {
      console.error(e)
    }
  }, 2000)
}

const loadPdfStatus = async () => {
  try {
    const res = await fetch(`${API_BASE_URL}/admin/refresh-trainings/status`, {
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      const data = await res.json()
      pdfStatus.value = data
      isPdfScraping.value = Boolean(data.is_running)
      if (!data.is_running && data.last_result) {
        pdfScrapeResult.value = data.last_result
      }
      if (isPdfScraping.value && !pdfPollTimer) {
        startPdfPolling()
      } else if (!isPdfScraping.value && pdfPollTimer) {
        stopPdfPolling()
      }
    }
  } catch (e) {
    console.error('Błąd pobierania statusu ekstrakcji PDF:', e)
  }
}

const triggerStopPdfScraper = async () => {
  if (isStoppingPdf.value) return
  isStoppingPdf.value = true
  if (pdfStatus.value) {
    pdfStatus.value.stop_requested = true
  }
  try {
    const res = await fetch(`${API_BASE_URL}/admin/refresh-trainings/stop`, {
      method: 'POST',
      headers: getAdminHeaders(),
    })
    if (res.ok) {
      pdfMessage.value = translate('admin.msgPdfStopSent')
    }
  } catch (e) {
    console.error('Błąd zatrzymywania ekstrakcji PDF:', e)
  } finally {
    setTimeout(() => {
      isStoppingPdf.value = false
    }, 2500)
  }
}

const cleanupAdminJobPolling = () => {
  stopScrapePolling()
  stopWeatherPolling()
  stopNightlyPolling()
  stopPdfPolling()
}

export function useAdminBackgroundJobs() {
  return {
    isScraping,
    isStoppingScraper,
    scrapeStatus,
    scrapeMessage,
    scrapeResult,
    loadScrapeStatus,
    startScrapePolling,
    triggerStopScraper,

    weatherStatus,
    isEnrichingWeather,
    isLoadingWeatherStatus,
    isStoppingWeather,
    weatherMessage,
    loadWeatherStatus,
    startWeatherPolling,
    triggerStopWeatherEnrichment,

    nightlyStatus,
    isNightlyScraping,
    isStoppingNightly,
    isLoadingNightlyStatus,
    nightlyMessage,
    loadNightlyStatus,
    startNightlyPolling,
    triggerStopNightlyScrape,

    isPdfScraping,
    isStoppingPdf,
    pdfStatus,
    pdfMessage,
    pdfScrapeResult,
    loadPdfStatus,
    startPdfPolling,
    triggerStopPdfScraper,

    seasonsRefreshTick,
    reviewRefreshTick,
    pendingReviewsHint,
    hasActiveBackgroundProcess,
    cleanupAdminJobPolling,
  }
}
