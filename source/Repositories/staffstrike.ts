import database from "../Config/database.js";
import { StaffStrike, StrikeRule } from "../Interfaces/database_types.js";
import { timestampNow } from "../utility_modules/utility_methods.js";

class StaffStrikeRepository {
    /**
     * Delete rows that have the expiration timestamp already passed
     */
    async deleteExpiredEntries(): Promise<void> {
        await database.query(`DELETE FROM staffstrike WHERE expires <= $1`,
            [Math.floor(Date.now() / 1000)]
        );
    }

    async deleteStrikeById(guildId: string, strike_id: number) {
        await database.query(`DELETE FROM staffstrike WHERE guild=$1 AND id=$2`, [guildId, strike_id]);
    }

    async countStrikes(guildId: string, memberId: string): Promise<number> {
        const result = await database.query<{ count: number }>(
            `SELECT COUNT(*) AS count
            FROM staffstrike
            WHERE guild=$1 AND striked=$2 AND expires > $3`,
            [guildId, memberId, timestampNow()]
        );

        return result.rows[0]!.count;
    }

    async getRulePunishment(guildId: string, strike_count: number): Promise<"kick" | "demote" | null> {
        const { rows: data } = await database.query<StrikeRule>(
            `SELECT punishment FROM strikerule WHERE guild=$1 AND strikecount=$2`,
            [guildId, strike_count]
        );

        return data[0]?.punishment ?? null;
    }

    async getStrikeRule(guildId: string, strike_count: number): Promise<StrikeRule & { id: number } | null> {
        const { rows: data } = await database.query<StrikeRule & { id: number }>(
            `SELECT * FROM strikerule WHERE guild=$1 AND strikecount=$2`, [guildId, strike_count]
        );

        return data[0] ?? null;
    }

    async getGuildStrikeRulesOrdered(guildId: string): Promise<(StrikeRule & { id: number })[]> {
        const { rows: data } = await database.query<StrikeRule & { id: number }>(
            `SELECT * FROM strikerule
            WHERE guild=$1
            ORDER BY strikecount DESC`,
            [guildId]
        );

        return data;
    }

    async upsertStrikeRule(
        guildId: string,
        strike_count: number,
        punishment: "kick" | "demote"
    ): Promise<StrikeRule & { id: number }> {
        const { rows: result } = await database.query<StrikeRule & { id: number }>(
            `INSERT INTO strikerule (guild, strikecount, punishment)
            VALUES ($1, $2, $3)
            ON CONFLICT (guild, strikecount)
            DO UPDATE SET
                punishment = EXCLUDED.punishment
            RETURNING *;`,
            [guildId, strike_count, punishment]
        );

        return result[0]!;
    }

    async deleteStrikeRule(guildId: string, strike_count: number) {
        await database.query(`DELETE FROM strikerule WHERE guild=$1 AND strikecount=$2`, [guildId, strike_count]);
    }

    /**
     * Returns the very next rule after the strike count specified.
     * 
     * Returns null if there is no rule whose trigger is above the provided strike_count.
     */
    async fetchNextTriggeringRule(
        guildId: string,
        strike_count: number
    ): Promise<StrikeRule & { id: number } | null> {
        const { rows: data } = await database.query<StrikeRule & { id: number }>(
            `SELECT * FROM strikerule
            WHERE guild=$1 AND strikecount > $2
            ORDER BY strikecount ASC
            LIMIT 1;`,
            [guildId, strike_count]
        );

        return data[0] ?? null;
    }

    async registerStrike(strike: StaffStrike): Promise<StaffStrike & { id: number }> {
        const { rows: result } = await database.query<StaffStrike & { id: number }>(
            `INSERT INTO staffstrike(guild, striked, striker, reason, expires)
            VALUES ($1, $2, $3, $4, $5)
            RETURNING *;`,
            [
                strike.guild,
                strike.striked,
                strike.striker,
                strike.reason,
                strike.expires
            ]
        );

        return result[0]!;
    }

    async clearStrikedEntries(guildId: string, striked: string) {
        await database.query(`DELETE FROM staffstrike WHERE guild=$1 AND striked=$2`, [guildId, striked]);
    }

    async getGuildMemberStrikes(guildId: string, memberId: string): Promise<(StaffStrike & { id: number })[]> {
        const { rows: data } = await database.query<StaffStrike & { id: number }>(
            `SELECT * FROM staffstrike
            WHERE guild=$1 AND striked=$2
            ORDER BY expires DESC;`,
            [guildId, memberId]
        );

        return data;
    }

    async removeStrikesByIds(guildId: string, ids: string[] | number[]) {
        await database.query(`DELETE FROM staffstrike WHERE guild=$1 AND id = ANY ($2::int[])`, [guildId, ids]);
    }
}

const StaffStrikeRepo = new StaffStrikeRepository();
export default StaffStrikeRepo;