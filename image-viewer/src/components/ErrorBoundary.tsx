import { Component, type ErrorInfo, type ReactNode } from "react";
import "./ErrorBoundary.css";

interface Props {
	// What stopped, as it reads in "… stopped working".
	what: string;
	children: ReactNode;
}

// Without one of these, anything that throws while drawing takes the whole
// page with it. This keeps it to the part that broke, so the panels still work.
class ErrorBoundary extends Component<Props, { broken: boolean }> {
	state = { broken: false };

	static getDerivedStateFromError() {
		return { broken: true };
	}

	componentDidCatch(error: Error, { componentStack }: ErrorInfo) {
		console.error(`${this.props.what} stopped working`, error, componentStack);
	}

	render() {
		if (!this.state.broken) return this.props.children;
		return (
			<div className="error-boundary" role="alert">
				<p>{this.props.what} stopped working. Everything you've saved is still there.</p>
				<button type="button" className="pn-btn pn-btn-primary" onClick={() => this.setState({ broken: false })}>
					Try again
				</button>
			</div>
		);
	}
}

export default ErrorBoundary;
