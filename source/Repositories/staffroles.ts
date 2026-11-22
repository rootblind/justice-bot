import database from "../Config/database.js";
import { StaffRoles } from "../Interfaces/database_types.js";

class StaffRolesRepository {
    async upsert(
        guildId: string,
        roleId: string,
        roleType: string,
        position: number
    ): Promise<StaffRoles & { id: number }> {
        const { rows: result } = await database.query<StaffRoles & { id: number }>(
            `INSERT INTO staffroles(guild, role, roletype, position)
            VALUES ($1, $2, $3, $4)
            ON CONFLICT (guild, role)
            DO UPDATE SET
                roletype = EXCLUDED.roletype,
                position = EXCLUDED.position
            RETURNING *;`,
            [guildId, roleId, roleType, position]
        );

        return result[0]!;
    }

    async deleteGuildRole(guildId: string, roleId: string) {
        await database.query(`DELETE FROM staffroles WHERE guild=$1 AND role=$2`, [guildId, roleId]);
    }

    async getByRoleId(guildId: string, roleId: string): Promise<null | StaffRoles & { id: number }> {
        const { rows: data } = await database.query<StaffRoles & { id: number }>(
            `SELECT * FROM staffroles WHERE guild=$1 AND role=$2`, [guildId, roleId]
        );

        return data[0] ?? null;
    }

    async getGuildRolesByType(guildId: string, roleType: string): Promise<(StaffRoles & { id: number })[]> {
        const { rows: data } = await database.query<StaffRoles & { id: number }>(
            `SELECT * FROM staffroles WHERE guild=$1 AND roletype=$2`, [guildId, roleType]
        );

        return data;
    }

    async deleteGuildRolesByType(guildId: string, roleType: string) {
        await database.query(`DELETE FROM staffroles WHERE guild=$1 AND roletype=$2`, [guildId, roleType]);
    }

    async getGuildRoles(guildId: string): Promise<(StaffRoles & { id: number })[]> {
        const { rows: data } = await database.query<(StaffRoles & { id: number })>(
            `SELECT * FROM staffroles WHERE guild=$1`, [guildId]
        );

        return data;
    }
}

const StaffRolesRepo = new StaffRolesRepository();

export default StaffRolesRepo;