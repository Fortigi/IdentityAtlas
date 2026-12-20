import React from 'react';
import Button from '@ui/components/ui/Button';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Uncaught error:', error, errorInfo);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-canvas">
          <div className="bg-danger/10 border border-danger/30 rounded-lg p-6 max-w-md text-center">
            <h2 className="text-danger font-semibold text-lg mb-2">Something went wrong</h2>
            <p className="text-danger text-sm mb-4">{this.state.error.message}</p>
            <Button variant="danger" size="lg" onClick={() => window.location.reload()}>
              Reload page
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
