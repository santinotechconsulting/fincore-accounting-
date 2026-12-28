import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected error occurred.' };
  }

  componentDidCatch(error: Error) {
    console.error('FinCore ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-slate-200 p-8">
            <h1 className="text-xl font-semibold text-slate-900">Unable to display this view</h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              FinCore encountered a data or rendering error. Your saved accounting records remain untouched in the database.
            </p>
            <div className="mt-4 p-3 bg-slate-50 border border-slate-200 font-mono text-xs text-slate-700 break-words">
              {this.state.message}
            </div>
            <button
              onClick={() => window.location.reload()}
              className="mt-6 px-4 py-2 text-sm font-medium text-white bg-emerald-900 hover:bg-emerald-800 transition-colors cursor-pointer"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
