import React from 'react';
export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 20, color: 'white', background: 'red', zIndex: 999999, position: 'fixed', inset: 0 }}>
          <h1>Algo salió mal.</h1>
          <pre>{this.state.error && this.state.error.toString()}</pre>
          <button onClick={() => this.setState({ hasError: false })}>Intentar de nuevo</button>
        </div>
      );
    }
    return this.props.children; 
  }
}
