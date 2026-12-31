import { createRouter, createWebHistory } from 'vue-router'
import { useAuth } from '@/stores/auth'
import { useNotice } from '@/stores/notice'
import { translate } from '@/i18n'
import { ensureFantasyPkConfig } from '@/composables/useFantasyPkConfig'
import { isChunkLoadError, recoverFromChunkError } from '@/utils/chunkRecovery'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'welcome',
      component: () => import('@/views/LoginView.vue'),
    },
    {
      path: '/dashboard',
      name: 'dashboard',
      component: () => import('@/views/DashboardView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/live',
      name: 'live',
      component: () => import('@/views/LiveView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/athletes',
      name: 'athletes',
      component: () => import('@/views/AthletesView.vue'),
    },
    {
      path: '/athletes/:fis_code',
      name: 'athlete-detail',
      component: () => import('@/views/AthleteDetailView.vue'),
    },
    {
      path: '/sessions',
      name: 'sessions',
      component: () => import('@/views/SessionsView.vue'),
    },
    {
      path: '/sessions/weekend/:key',
      name: 'weekend-summary',
      component: () => import('@/views/WeekendSummaryView.vue'),
    },
    {
      path: '/sessions/:id',
      name: 'session-detail',
      component: () => import('@/views/SessionDetailsView.vue'),
    },
    {
      path: '/hills',
      name: 'hills',
      component: () => import('@/views/HillsView.vue'),
    },
    {
      path: '/calendar',
      name: 'calendar',
      component: () => import('@/views/CalendarView.vue'),
    },
    {
      path: '/standings',
      name: 'standings',
      component: () => import('@/views/StandingsView.vue'),
    },
    {
      path: '/stats',
      name: 'stats',
      component: () => import('@/views/SearchView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/predictions',
      name: 'predictions',
      component: () => import('@/views/PredictionsView.vue'),
      meta: { requiresPro: true },
    },
    {
      path: '/my-squad',
      name: 'my-squad',
      component: () => import('@/views/MySquadView.vue'),
      meta: { requiresAuth: true, requiresEsm: true },
    },
    {
      path: '/draft',
      name: 'draft',
      component: () => import('@/views/DraftView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/draft/league/:id',
      name: 'draft-league',
      component: () => import('@/views/DraftLeagueView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/fantasy-pk',
      name: 'fantasy-pk',
      component: () => import('@/views/fantasyPk/FantasyPkView.vue'),
      meta: { requiresAuth: true, requiresFantasyPk: true },
    },
    {
      path: '/profile',
      name: 'profile',
      component: () => import('@/views/ProfileView.vue'),
      meta: { requiresAuth: true },
    },
    {
      path: '/login',
      name: 'login',
      component: () => import('@/views/LoginView.vue'),
    },
    {
      path: '/admin',
      name: 'admin',
      component: () => import('@/views/AdminView.vue'),
      meta: { requiresAdmin: true },
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/athletes',
    },
  ],
})

const isProtectedRouteMeta = (meta: Record<string, any>) =>
  Boolean(meta?.requiresAuth || meta?.requiresPro || meta?.requiresAdmin)

router.beforeEach(async (to, from) => {
  const auth = useAuth()
  const notice = useNotice()

  try {
    if (auth.token.value && auth.isTokenExpired()) {
      auth.expireSession()
      if (isProtectedRouteMeta(to.meta)) {
        return { path: '/login', query: { expired: '1', redirect: to.fullPath } }
      }
    }

    // If token exists but user profile is missing, refresh it
    if (auth.token.value && !auth.user.value) {
      await auth.fetchMe()
      if (!auth.isAuthenticated.value && isProtectedRouteMeta(to.meta)) {
        return { path: '/login', query: { expired: '1', redirect: to.fullPath } }
      }
    }

    if ((to.path === '/login' || to.path === '/') && auth.isAuthenticated.value) {
      return '/dashboard'
    }

    // Fantasy PK feature flag protection
    if (to.meta.requiresFantasyPk) {
      const pkCfg = await ensureFantasyPkConfig()
      if (!pkCfg.enabled) {
        return '/'
      }
    }

    // ESM-only route protection (/my-squad)
    if (to.meta.requiresEsm && !auth.hasEsm.value) {
      return auth.isAuthenticated.value ? '/dashboard' : '/athletes'
    }

    const handleBlockedRoute = (title: string, message: string, badge?: string, requiresLogin = false) => {
      notice.showNotice({
        title,
        message,
        badge,
        requiresLogin,
      })
      if (from.name) {
        return false
      }
      return auth.isAuthenticated.value ? '/dashboard' : '/athletes'
    }

    // Admin route protection
    if (to.meta.requiresAdmin) {
      if (!auth.isAuthenticated.value) {
        return {
          path: '/login',
          query: {
            ...(auth.sessionExpiredReason.value === 'expired' ? { expired: '1' } : {}),
            redirect: to.fullPath,
          },
        }
      }
      if (!auth.isAdmin.value) {
        return handleBlockedRoute(
          translate('router.noAccess'),
          translate('router.noAccessMsg'),
          translate('router.blockedBadge')
        )
      }
    }

    // Auth route protection (Porównywarka, Draft, Profil)
    if (to.meta.requiresAuth) {
      if (!auth.isAuthenticated.value) {
        return handleBlockedRoute(
          translate('router.loginReqTitle'),
          translate('router.loginReqMsg'),
          translate('router.loginReqBadge'),
          true
        )
      }
    }

    // PRO route protection (Przewidywania AI, wyceny Fantasy)
    if (to.meta.requiresPro) {
      if (!auth.isAuthenticated.value) {
        return handleBlockedRoute(
          translate('router.proLoginTitle'),
          translate('router.proLoginMsg'),
          'PRO',
          true
        )
      }
      if (!auth.isPro.value) {
        return handleBlockedRoute(
          translate('router.proReqTitle'),
          translate('router.proReqMsg'),
          'PRO'
        )
      }
    }

    return true
  } catch (err) {
    console.error('[Router guard error]', err)
    if (isProtectedRouteMeta(to.meta) && !auth.isAuthenticated.value) {
      return { path: '/login', query: { redirect: to.fullPath } }
    }
    return true
  }
})

router.onError((error, to) => {
  if (isChunkLoadError(error)) {
    recoverFromChunkError(to?.fullPath)
    return
  }
  console.error('[Router navigation error]', error)
})

export default router
