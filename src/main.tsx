import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const ua = navigator.userAgent || "";
const androidWebView = /Android/i.test(ua) && /;\s*wv\)|\bwv\b/i.test(ua);
if (androidWebView || window.AuctionQuizApp || window.__AUCTION_QUIZ_DEVICE__) {
  document.documentElement.classList.add("android-wv");
}

function syncAppViewportHeight() {
  const viewport = window.visualViewport;
  const height = viewport?.height ?? window.innerHeight;
  document.documentElement.style.setProperty("--app-viewport-height", `${Math.round(height)}px`);
}

syncAppViewportHeight();
window.addEventListener("resize", syncAppViewportHeight);
window.visualViewport?.addEventListener("resize", syncAppViewportHeight);
window.visualViewport?.addEventListener("scroll", syncAppViewportHeight);

createRoot(document.getElementById('root')!).render(<App />);
