import { lazy, Suspense } from 'react';
import { PlanEditor } from './editor/PlanEditor';
import { useStore } from './store';
import { PropertiesPanel } from './ui/PropertiesPanel';
import { Toolbar } from './ui/Toolbar';
import { ToolOptions } from './editor/ToolOptions';

// 3D-delen är stor, så den laddas först när den behövs
const View3D = lazy(() => import('./view3d/View3D'));

export function App() {
  const mode = useStore((s) => s.viewMode);
  return (
    <div className="app">
      <Toolbar />
      <ToolOptions />
      <main>
        {/* 2D-editorn finns alltid kvar (för kortkommandon och ångra), men döljs i 3D-läge */}
        <div className="pane" style={{ display: mode === '3d' ? 'none' : 'flex' }}>
          <PlanEditor />
        </div>
        {mode !== '2d' && (
          <div className="pane">
            <Suspense fallback={<div className="loading">Laddar 3D …</div>}>
              <View3D />
            </Suspense>
          </div>
        )}
        <PropertiesPanel />
      </main>
    </div>
  );
}
