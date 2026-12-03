import { apiFetch } from "../api";
import { useEffect, useState } from "react";

interface MediaAttachment {
    id: string;
    sensorMacAddress: string;
    originalFileName: string;
    contentType: string;
    fileSize: number;
    uploadedAt: string;
}

interface MediaListProps {
    sensorMacAddress: string;
}

function MediaList({
    sensorMacAddress
}: MediaListProps) {
    const [error, setError] = useState("");
    const [attachments, setAttachments] =
        useState<MediaAttachment[]>([]);

    useEffect(() => {
        if (!sensorMacAddress) return;

        const controller = new AbortController();
        apiFetch(`/api/media/${encodeURIComponent(sensorMacAddress)}`, { signal: controller.signal })
            .then(response => response.ok ? response.json() : Promise.reject(new Error()))
            .then(data => {
                if (!controller.signal.aborted) setAttachments(data);
            })
            .catch(() => {
                if (!controller.signal.aborted) setError("Could not load attachments.");
            });
        return () => controller.abort();

    }, [sensorMacAddress]);

    if (!sensorMacAddress) {
        return (
            <p>
                Select a sensor to view its attachments.
            </p>
        );
    }

    return (
        <section className="media-list">
            <h3>Attached Files</h3>

            {error ? <p role="alert">{error}</p> : attachments.length === 0 ? (
                <p>
                    No attachments found for this sensor.
                </p>
            ) : (
                <div className="scroll-list" tabIndex={0} role="region" aria-label="Attached files list">
                {attachments.map(attachment => (
                    <div
                        className="media-item"
                        key={attachment.id}
                    >
                        <div>
                            <strong>
                                {attachment.originalFileName}
                            </strong>

                            <p>
                                {(attachment.fileSize / 1024)
                                    .toFixed(1)} KB
                            </p>
                        </div>

                        <a
                            href={`/api/media/download/${attachment.id}`}
                        >
                            Download
                        </a>
                    </div>
                ))}
                </div>
            )}
        </section>
    );
}

export default MediaList;
