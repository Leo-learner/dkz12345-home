import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/tokens.css';
import '../styles/glass.css';
import '../styles/animations.css';
import '../styles/app.css';
import './mobile.css';
import { MobileApp } from './MobileApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MobileApp />
  </StrictMode>,
);
