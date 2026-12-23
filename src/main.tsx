import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { initServer } from './io/server';
import { ViewerApp } from './ui/ViewerApp';
import { VIEWER } from './viewer';

if (!VIEWER) void initServer();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {VIEWER ? <ViewerApp token={VIEWER} /> : <App />}
  </StrictMode>,
);
