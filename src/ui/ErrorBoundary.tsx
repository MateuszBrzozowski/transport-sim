import { Component, type ErrorInfo, type ReactNode } from 'react'

/**
 * Błąd w renderowaniu nie zostawia pustego ekranu: pokazujemy komunikat i przycisk odświeżenia.
 * Zapis gry jest w localStorage, więc po odświeżeniu stan wraca.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Błąd interfejsu', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="crash">
        <h2>Coś poszło nie tak w interfejsie</h2>
        <p>Stan gry jest zapisany. Odśwież stronę, żeby grać dalej.</p>
        <pre>{error.message}</pre>
        <button className="primary" onClick={() => location.reload()}>
          Odśwież
        </button>
      </div>
    )
  }
}
