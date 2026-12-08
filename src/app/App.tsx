import { useEffect } from 'react';
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ToastProvider } from '@/components/ui/Toast';
import { ErrorBoundary } from './ErrorBoundary';
import { Launcher } from './Launcher';
import { HealthShell } from '@/health/screens/HealthShell';
import { TodayPage } from '@/health/screens/TodayPage';
import { TrainPage } from '@/health/screens/TrainPage';
import { ProgressPage } from '@/health/screens/ProgressPage';
import { MePage } from '@/health/screens/MePage';
import { ScanPage } from '@/health/screens/ScanPage';
import { SearchPage } from '@/health/screens/SearchPage';
import { BarcodePage } from '@/health/screens/BarcodePage';
import { RunPage } from '@/health/screens/RunPage';
import { InsightsPage } from '@/health/screens/InsightsPage';
import { PhotosPage } from '@/health/screens/PhotosPage';
import { PlanPage } from '@/health/screens/PlanPage';
import { TrainingPlanPage } from '@/health/screens/TrainingPlanPage';
import { seedDefaults } from '@/health/services/food';

export function App() {
  useEffect(() => {
    void seedDefaults();
    if (navigator.storage?.persist) void navigator.storage.persist();
  }, []);
  return (
    <ErrorBoundary>
      <ToastProvider>
        <HashRouter>
          <Routes>
            <Route path="/" element={<Launcher />} />
            <Route path="/health" element={<HealthShell />}>
              <Route index element={<TodayPage />} />
              <Route path="train" element={<TrainPage />} />
              <Route path="progress" element={<ProgressPage />} />
              <Route path="me" element={<MePage />} />
            </Route>
            <Route path="/health/scan" element={<ScanPage />} />
            <Route path="/health/search" element={<SearchPage />} />
            <Route path="/health/barcode" element={<BarcodePage />} />
            <Route path="/health/run" element={<RunPage />} />
            <Route path="/health/insights" element={<InsightsPage />} />
            <Route path="/health/photos" element={<PhotosPage />} />
            <Route path="/health/plan" element={<PlanPage />} />
            <Route path="/health/training-plan" element={<TrainingPlanPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </HashRouter>
      </ToastProvider>
    </ErrorBoundary>
  );
}
