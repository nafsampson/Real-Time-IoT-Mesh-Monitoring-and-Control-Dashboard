import type { Sensor } from "./App";

export const deploymentLocations = [
    "Cape Town Facility", "Johannesburg Facility", "Durban Facility", "Pretoria Facility",
    "Gqeberha Facility", "Bloemfontein Facility", "East London Facility", "Polokwane Facility",
    "Mbombela Facility", "Kimberley Facility",
];

export function relaysAt(sensors: Sensor[], location: string) {
    return sensors.filter(sensor => sensor.actuatorType === "Relay"
        && sensor.deploymentLocation.toLowerCase() === location.trim().toLowerCase());
}
