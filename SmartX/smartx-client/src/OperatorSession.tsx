import { useEffect, useState, type FormEvent } from "react";
import App from "./App";
import { apiFetch } from "./api";
import { Network } from "lucide-react";
import { ThemeToggle, type Theme } from "./Components/DashboardShell";

const themeStorageKey = "smartx-mosaic-theme";

function initialTheme(): Theme {
    const saved = window.localStorage.getItem(themeStorageKey);
    if (saved === "dark" || saved === "light") return saved;
    return "light";
}

export default function OperatorSession() {
    const [status, setStatus] = useState<"checking" | "signed-out" | "signed-in">("checking");
    const [key, setKey] = useState("");
    const [error, setError] = useState("");
    const [busy, setBusy] = useState(false);
    const [theme, setTheme] = useState(initialTheme);

    useEffect(() => {
        document.documentElement.dataset.smartxTheme = theme;
        window.localStorage.setItem(themeStorageKey, theme);
    }, [theme]);

    function toggleTheme() {
        setTheme(current => current === "light" ? "dark" : "light");
    }

    useEffect(() => {
        const controller = new AbortController();
        apiFetch("/api/session", { signal: controller.signal })
            .then(response => {
                if (response.status !== 204 && response.status !== 401) {
                    throw new Error("Could not check your session.");
                }
                setStatus(response.status === 204 ? "signed-in" : "signed-out");
            })
            .catch(() => {
                if (!controller.signal.aborted) {
                    setError("Could not connect to the Smart X API.");
                    setStatus("signed-out");
                }
            });
        function expireSession() {
            setStatus("signed-out");
            setError("Your session expired. Sign in again.");
        }
        window.addEventListener("smartx-session-expired", expireSession);
        return () => {
            controller.abort();
            window.removeEventListener("smartx-session-expired", expireSession);
        };
    }, []);

    async function signIn(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!key.trim()) {
            setError("Enter your operator key.");
            return;
        }
        setBusy(true);
        setError("");
        try {
            const response = await apiFetch("/api/session", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ key }),
            });
            if (response.status === 401) {
                setError("The operator key is incorrect.");
            } else if (response.status === 429) {
                setError("Too many attempts. Try again in a minute.");
            } else if (response.status === 204) {
                setKey("");
                setStatus("signed-in");
            } else {
                setError("Sign-in failed. Check that the API is running.");
            }
        } catch {
            setError("Could not connect to the Smart X API.");
        } finally {
            setBusy(false);
        }
    }

    async function signOut() {
        setError("");
        try {
            const response = await apiFetch("/api/session", { method: "DELETE" });
            if (response.status !== 204 && response.status !== 401) {
                throw new Error();
            }
            setStatus("signed-out");
        } catch {
            setError("Could not sign out. Try again.");
        }
    }

    if (status === "checking") return <main className="operator-entry"><p>Checking your session…</p></main>;

    if (status === "signed-in") {
        return <App onSignOut={signOut} sessionError={error} theme={theme} onToggleTheme={toggleTheme} />;
    }

    return (
        <main className="operator-entry">
            <section className="operator-card">
                <div className="mosaic-auth-tools">
                    <span className="mosaic-brand-mark"><Network size={20} aria-hidden="true" /></span>
                    <ThemeToggle theme={theme} onToggle={toggleTheme} />
                </div>
                <h1>Smart X</h1>
                <p>Enter your operator key to access the gateway.</p>
                <form noValidate onSubmit={signIn} className="form-group">
                    <label htmlFor="operator-key">Operator key</label>
                    <input id="operator-key" type="password" value={key} required
                        onChange={event => setKey(event.target.value)} />
                    <button type="submit" className="primary-button" disabled={busy}>Sign in</button>
                    {error && <p className="error-message" role="alert">{error}</p>}
                </form>
            </section>
        </main>
    );
}
