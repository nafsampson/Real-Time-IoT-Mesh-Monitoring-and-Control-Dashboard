import { apiFetch } from "../api";
import type { Sensor } from "../App";
import { deploymentLocations, relaysAt } from "../devices";
import { Fragment, useRef, useState, type ClipboardEvent } from "react";

const macAddressFormat = /^(?:[0-9a-f]{12}|[0-9a-f]{2}([:-])(?:[0-9a-f]{2}\1){4}[0-9a-f]{2})$/i;
const emptyMacPairs = ["", "", "", "", "", ""];

interface SensorRegistrationProps {
    onSensorRegistered: () => void;
    sensors: Sensor[];
}

function SensorRegistration({
    onSensorRegistered, sensors,
}: SensorRegistrationProps) {
    const [macPairs, setMacPairs] = useState(emptyMacPairs);
    const macInputs = useRef<Array<HTMLInputElement | null>>([]);
    const [deploymentLocation, setDeploymentLocation] = useState("");
    const [category, setCategory] = useState("Environmental");
    const [customLocation, setCustomLocation] = useState("");
    const [actuatorType, setActuatorType] = useState("");
    const [linkedRelay, setLinkedRelay] = useState("");
    const location = deploymentLocation === "__new" ? customLocation.trim() : deploymentLocation;
    const locations = [...new Map([...sensors.map(sensor => sensor.deploymentLocation), ...deploymentLocations]
        .map(name => [name.toLowerCase(), name])).values()].sort((a, b) => a.localeCompare(b));
    const relays = relaysAt(sensors, location);

    const [message, setMessage] = useState("");
    const [error, setError] = useState("");

    function changeMacPair(index: number, input: string) {
        const pair = input.replace(/[^0-9a-f]/gi, "").slice(0, 2).toUpperCase();
        setMacPairs(pairs => pairs.map((value, position) => position === index ? pair : value));
        if (pair.length === 2 && pair !== macPairs[index]) {
            const next = macInputs.current[index + 1];
            next?.focus();
            next?.select();
        }
    }

    function pasteMacAddress(event: ClipboardEvent<HTMLInputElement>) {
        const address = event.clipboardData.getData("text").trim();
        if (address.length <= 2) return;

        event.preventDefault();
        if (!macAddressFormat.test(address)) {
            setError("Paste a MAC address with six pairs of hex digits.");
            return;
        }

        const hex = address.replace(/[:-]/g, "").toUpperCase();
        setMacPairs(emptyMacPairs.map((_, index) => hex.slice(index * 2, index * 2 + 2)));
        setError("");
        macInputs.current[5]?.focus();
    }

    const handleSubmit = async (event: React.FormEvent) => {
        event.preventDefault();

        setMessage("");
        setError("");

        const incompletePair = macPairs.findIndex(pair => pair.length !== 2);
        if (incompletePair !== -1) {
            setError("Enter two hex digits in each of the six MAC address boxes.");
            macInputs.current[incompletePair]?.focus();
            return;
        }

        if (!location) {
            setError("Deployment location is required.");
            return;
        }

        if (category === "Actuator" && !actuatorType) {
            setError("Choose an actuator type.");
            return;
        }

        try {
            const response = await apiFetch(
                "/api/sensors",
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        macAddress: macPairs.join(":"),
                        deploymentLocation: location,
                        category,
                        actuatorType: category === "Actuator" ? actuatorType : null,
                        linkedRelayMacAddress: category === "Power Consumption" ? linkedRelay || null : null,
                        isOnline: true,
                    }),
                }
            );

            const data = await response.json();

            if (!response.ok) {
                setError(data.message || "Failed to register sensor.");
                return;
            }

            setMessage("Sensor registered successfully.");

            setMacPairs(emptyMacPairs);
            setDeploymentLocation("");
            setCustomLocation("");
            setActuatorType("");
            setLinkedRelay("");
            setCategory("Environmental");

            onSensorRegistered();
        } catch (error) {
            console.error("Error registering sensor:", error);
            setError("Unable to connect to the Smart-X API.");
        }
    };

    return (
        <section className="registration">
            <div className="section-heading">
                <div>
                    <h2>Register Sensor</h2>
                    <p>Add a new device to the Smart-X gateway.</p>
                </div>
            </div>

            <form noValidate onSubmit={handleSubmit} className="registration-form">
                <div className="form-group">
                    <label id="macAddressLabel" htmlFor="macAddress-0">MAC Address</label>
                    <div className="mac-address-input" role="group"
                        aria-labelledby="macAddressLabel" aria-describedby="macAddressHint">
                        {macPairs.map((pair, index) => (
                            <Fragment key={index}>
                                {index > 0 && <span aria-hidden="true">:</span>}
                                <input
                                    ref={input => { macInputs.current[index] = input; }}
                                    id={`macAddress-${index}`}
                                    type="text"
                                    maxLength={2}
                                    aria-label={`MAC address pair ${index + 1} of 6`}
                                    autoComplete="off"
                                    autoCapitalize="characters"
                                    spellCheck={false}
                                    value={pair}
                                    onChange={event => changeMacPair(index, event.target.value)}
                                    onPaste={pasteMacAddress}
                                    onKeyDown={event => {
                                        if (event.key === "Backspace" && !pair && index > 0) {
                                            const previous = macInputs.current[index - 1];
                                            previous?.focus();
                                            previous?.setSelectionRange(2, 2);
                                            event.preventDefault();
                                        }
                                    }}
                                />
                            </Fragment>
                        ))}
                    </div>
                    <small id="macAddressHint">Enter two hex digits per box or paste a full address.</small>
                </div>

                <div className="form-group">
                    <label htmlFor="deploymentLocation">
                        Deployment Location
                    </label>
                    <select id="deploymentLocation" value={deploymentLocation}
                        onChange={event => { setDeploymentLocation(event.target.value); setLinkedRelay(""); }}>
                        <option value="">Select a location</option>
                        {locations.map(name => <option key={name} value={name}>{name}</option>)}
                        <option value="__new">Add a new location</option>
                    </select>
                    {deploymentLocation === "__new" && <label>
                        New location name
                        <input value={customLocation}
                            onChange={event => { setCustomLocation(event.target.value); setLinkedRelay(""); }} />
                    </label>}
                </div>

                <div className="form-group">
                    <label htmlFor="category">Sensor Category</label>
                    <select
                        id="category"
                        value={category}
                        onChange={(event) => setCategory(event.target.value)}
                    >
                        <option value="Environmental">Environmental</option>
                        <option value="Power Consumption">
                            Power Consumption
                        </option>
                        <option value="Actuator">Actuator</option>
                    </select>
                </div>

                {category === "Actuator" && <div className="form-group">
                    <label htmlFor="actuatorType">Actuator type</label>
                    <select id="actuatorType" value={actuatorType} required
                        onChange={event => setActuatorType(event.target.value)}>
                        <option value="">Select an actuator type</option>
                        <option value="Relay">Relay</option>
                        <option value="Valve">Valve</option>
                    </select>
                </div>}

                {category === "Power Consumption" && <div className="form-group">
                    <label htmlFor="linkedRelay">Linked relay (optional)</label>
                    <select id="linkedRelay" value={linkedRelay} onChange={event => setLinkedRelay(event.target.value)}>
                        <option value="">No linked relay</option>
                        {relays.map(relay => <option key={relay.macAddress} value={relay.macAddress}>{relay.macAddress}</option>)}
                    </select>
                    <small>
                        {!location ? "Select a deployment location to see its relays."
                            : relays.length ? "Choose a relay here or link one later in Commands."
                            : "No relays at this location. Register a Relay actuator here to link it later. Valves cannot be linked to power meters."}
                    </small>
                </div>}

                <div className="registration-actions">
                    <button type="submit" className="primary-button">Register Sensor</button>
                </div>
            </form>

            {message && <p className="success-message">{message}</p>}
            {error && <p className="error-message" role="alert">{error}</p>}
        </section>
    );
}

export default SensorRegistration;
