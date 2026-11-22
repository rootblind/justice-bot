import database from '../Config/database.js';
import type { StaffStrike } from "../Interfaces/database_types.js";

export default async function StaffStrike(): Promise<void> {
    try {
        await database.query(
            `CREATE TABLE IF NOT EXISTS staffstrike(
                id SERIAL PRIMARY KEY,
                guild BIGINT NOT NULL,
                striked BIGINT NOT NULL,
                striker BIGINT NOT NULL,
                reason TEXT NOT NULL,
                expires BIGINT NOT NULL
            )`
        );

        await database.query(
            `CREATE TABLE IF NOT EXISTS strikerule(
                id SERIAL PRIMARY KEY,
                guild BIGINT NOT NULL,
                strikecount INT NOT NULL,
                punishment TEXT NOT NULL,
                CONSTRAINT strikerule_guild_strikecount UNIQUE (guild, strikecount)
            )`
        );
    } catch (error) {
        console.error(error);
        throw error;
    }
}