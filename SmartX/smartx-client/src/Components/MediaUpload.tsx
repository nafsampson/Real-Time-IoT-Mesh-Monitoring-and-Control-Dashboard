import { apiFetch } from "../api";
import { useState } from "react";

interface Sensor {
    macAddress: string;
}

interface MediaUploadProps {
    sensors: Sensor[];
    onUploaded: () => void;
}

function MediaUpload({
    sensors,
    onUploaded,
}: MediaUploadProps) {
    const [sensorMacAddress, setSensorMacAddress] = useState("");
    const [file, setFile] = useState<File | null>(null);
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");

    const handleUpload = async () => {
        setMessage("");
        setError("");

        if (!sensorMacAddress) {
            setError("Please select a sensor.");
            return;
        }

        if (!file) {
            setError("Please select a file.");
            return;
        }

        const formData = new FormData();
        formData.append("file", file);
        formData.append("sensorMacAddress", sensorMacAddress);

        try {
            const response = await apiFetch(
                "/api/media/upload",
                {
                    method: "POST",
                    body: formData,
                }
            );

            const data = await response.json();

            if (!response.ok) {
                setError(data.message || "File upload failed.");
                return;
            }

            setMessage("File uploaded successfully.");
            setFile(null);
            onUploaded();
        } catch (err) {
            console.error("Error uploading file:", err);
            setError("Unable to connect to the API.");
        }
    };

    return (
        <section className="media-section">
            <div className="section-heading">
                <h2>Sensor Media & Logs</h2>
                <p>Attach a config file, photo, or log to a registered sensor.</p>
            </div>

            <form className="media-form" noValidate onSubmit={event => {
                event.preventDefault();
                void handleUpload();
            }}>
                <div className="form-group">
                    <label htmlFor="mediaSensor">Sensor</label>
                    <select
                        id="mediaSensor"
                        value={sensorMacAddress}
                        onChange={(event) =>
                            setSensorMacAddress(event.target.value)
                        }
                    >
                        <option value="">Select a sensor</option>
                        {sensors.map((sensor) => (
                            <option
                                key={sensor.macAddress}
                                value={sensor.macAddress}
                            >
                                {sensor.macAddress}
                            </option>
                        ))}
                    </select>
                </div>

                <div className="form-group">
                    <label htmlFor="mediaFile">Attachment</label>
                    <input
                        id="mediaFile"
                        type="file"
                        accept=".jpg,.jpeg,.png,.json,.txt,.xml,.log"
                        onChange={(event) =>
                            setFile(event.target.files?.[0] || null)
                        }
                    />
                </div>

                <button
                    type="submit"
                    className="primary-button media-upload-action"
                >
                    Upload Attachment
                </button>
            </form>

            {message && <p className="success-message" role="status">{message}</p>}
            {error && <p className="error-message" role="alert">{error}</p>}
        </section>
    );
}

export default MediaUpload;
