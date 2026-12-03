export function apiFetch(input: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (init.method && !["GET", "HEAD"].includes(init.method.toUpperCase())) {
        headers.set("X-SmartX-Request", "1");
    }
    return fetch(input, { ...init, headers, credentials: "same-origin" }).then(response => {
        if (response.status === 401 && input !== "/api/session") {
            window.dispatchEvent(new Event("smartx-session-expired"));
        }
        return response;
    });
}
