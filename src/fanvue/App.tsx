import { useEffect, lazy, Suspense } from 'react'
import { HashRouter, Routes, Route, useLocation, useNavigate } from 'react-router-dom'
// AnimatePresence removed — caused blank screen in Telegram WebView
import ErrorBoundary from './components/ErrorBoundary'
import BackgroundOrbs from './components/BackgroundOrbs'
import Navigation from './components/Navigation'
import LoadingScreen from './components/LoadingScreen'
import Home from './pages/Home'
import Market from './pages/Market'
import ProductDetail from './pages/ProductDetail'
import Deposit from './pages/Deposit'
import Profile from './pages/Profile'
import Orders from './pages/Orders'
import Deposits from './pages/Deposits'
import Support from './pages/Support'
import SupportHub from './pages/SupportHub'
import Settings from './pages/Settings'
import RefCalendar from './pages/RefCalendar'

const AdminLayout = lazy(() => import('./admin/AdminLayout'))
const AdminDashboard = lazy(() => import('./admin/AdminDashboard'))
const AdminOrders = lazy(() => import('./admin/AdminOrders'))
const AdminProducts = lazy(() => import('./admin/AdminProducts'))
const AdminUsers = lazy(() => import('./admin/AdminUsers'))
const AdminSupport = lazy(() => import('./admin/AdminSupport'))
const AdminSettings = lazy(() => import('./admin/AdminSettings'))
const AdminLogs = lazy(() => import('./admin/AdminLogs'))
const AdminBroadcast = lazy(() => import('./admin/AdminBroadcast'))
const AdminPhotos = lazy(() => import('./admin/AdminPhotos'))
const AdminMore = lazy(() => import('./admin/AdminMore'))
const AdminReferrals = lazy(() => import('./admin/AdminReferrals'))
const AdminDeposits = lazy(() => import('./admin/AdminDeposits'))
import { useStore } from './store'
import { useTelegram } from './hooks/useTelegram'
import { ToastProvider } from './components/Toast'

const HIDE_NAV = ['/deposit', '/settings', '/admin', '/support', '/referral-calendar']

function MaintenanceScreen() {
  const lang = useStore((s) => s.lang)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', padding: 32, textAlign: 'center', gap: 16 }}>
      <div style={{ fontSize: 56 }}>🔧</div>
      <div className="t-lg fw-black">{lang === 'ru' ? 'Технические работы' : 'Maintenance'}</div>
      <div className="t-sm t-muted">{lang === 'ru' ? 'Магазин временно недоступен. Вернитесь через несколько минут.' : 'The shop is temporarily unavailable. Please check back in a few minutes.'}</div>
    </div>
  )
}

function AppInner() {
  const location = useLocation()
  const navigate = useNavigate()
  const { isLoading, initUser, maintenance } = useStore()
  const { init, showBackButton } = useTelegram()

  useEffect(() => {
    init()
    initUser()

    const block = (e: Event) => e.preventDefault()
    document.addEventListener('contextmenu', block, { passive: false })
    return () => document.removeEventListener('contextmenu', block)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Wire Telegram native back button to history navigation
  useEffect(() => {
    if (location.pathname === '/') return
    const cleanup = showBackButton(() => navigate(-1))
    return cleanup
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname])

  const isAdminRoute = location.pathname.startsWith('/admin')
  const showNav = !HIDE_NAV.some((p) => location.pathname.startsWith(p)) &&
    !location.pathname.startsWith('/product/')

  if (maintenance) return <MaintenanceScreen />

  if (isAdminRoute) {
    return (
      <div className="app" role="application">
        <a href="#main-content" className="sr-only-focusable" style={{ position: 'absolute', left: -9999, top: 'auto', width: 1, height: 1, overflow: 'hidden', zIndex: 999 }}>Skip to content</a>
        <BackgroundOrbs />
        <Suspense fallback={<LoadingScreen />}>
          <Routes>
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<AdminDashboard />} />
              <Route path="orders" element={<AdminOrders />} />
              <Route path="products" element={<AdminProducts />} />
              <Route path="users" element={<AdminUsers />} />
              <Route path="support" element={<AdminSupport />} />
              <Route path="settings" element={<AdminSettings />} />
              <Route path="logs" element={<AdminLogs />} />
              <Route path="broadcast" element={<AdminBroadcast />} />
              <Route path="photos" element={<AdminPhotos />} />
              <Route path="more" element={<AdminMore />} />
              <Route path="referrals" element={<AdminReferrals />} />
              <Route path="deposits" element={<AdminDeposits />} />
            </Route>
          </Routes>
        </Suspense>
      </div>
    )
  }

  return (
    <div className="app" role="application">
      <a href="#main-content" className="sr-only-focusable" style={{ position: 'absolute', left: -9999, top: 'auto', width: 1, height: 1, overflow: 'hidden', zIndex: 999 }}>Skip to content</a>
      <BackgroundOrbs />
      <div
        id="main-content"
        className={`scroll-area${location.pathname === '/' ? ' vault-scroll' : ''}${!showNav && location.pathname !== '/' ? ' no-nav' : ''}`}
        role="main"
      >
        <Routes location={location}>
          <Route path="/" element={<Home />} />
          <Route path="/market" element={<Market />} />
          <Route path="/product/:id" element={<ProductDetail />} />
          <Route path="/deposit" element={<Deposit />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/orders" element={<Orders />} />
          <Route path="/deposits" element={<Deposits />} />
          <Route path="/support" element={<SupportHub />} />
          <Route path="/support/chat" element={<Support />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/referral-calendar" element={<RefCalendar />} />
        </Routes>
      </div>
      {showNav && <Navigation />}
    </div>
  )
}

export default function App() {
  return (
    <ErrorBoundary>
      <HashRouter>
        <ToastProvider>
          <AppInner />
        </ToastProvider>
      </HashRouter>
    </ErrorBoundary>
  )
}
