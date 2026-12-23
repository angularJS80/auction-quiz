import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

const ua = navigator.userAgent || "";
const androidWebView = /Android/i.test(ua) && /;\s*wv\)|\bwv\b/i.test(ua);
if (androidWebView || window.AuctionQuizApp || window.__AUCTION_QUIZ_DEVICE__) {
  document.documentElement.classList.add("android-wv");
}

createRoot(document.getElementById('root')!).render(<App />);
