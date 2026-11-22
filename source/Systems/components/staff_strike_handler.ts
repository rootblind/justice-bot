import { EmbedBuilder, Guild, GuildMember, Role, TextChannel } from "discord.js";
import StaffStrikeRepo from "../../Repositories/staffstrike.js";
import { StaffRoles, StaffStrike } from "../../Interfaces/database_types.js";
import StaffRolesRepo from "../../Repositories/staffroles.js";
import { fetchGuildRole, fetchLogsChannel, fetchStaffRole } from "../../utility_modules/discord_helpers.js";

export class NoPermissionError extends Error { };
export class EmptyStaffRolesError extends Error { };
export class NoStaffServerRoleError extends Error { };

export function embed_strike(
    striker: GuildMember,
    striked: GuildMember,
    strike: StaffStrike
): EmbedBuilder {
    return new EmbedBuilder()
        .setColor("Red")
        .setAuthor({
            name: `${striked.user.username} has been striked`,
            iconURL: striked.displayAvatarURL()
        })
        .addFields(
            {
                name: "Executor",
                value: striker.toString(),
                inline: true
            },
            {
                name: "Target",
                value: striked.toString(),
                inline: true
            },
            {
                name: "Reason",
                value: strike.reason,
                inline: false
            },
            {
                name: "Expires",
                value: `<t:${strike.expires}:R>`,
                inline: false
            }
        )
        .setTimestamp()
        .setFooter({ text: `Target ID: ${striked.id}` });
}

function embedKick(member: GuildMember, strikeCount: number): EmbedBuilder {
    return new EmbedBuilder()
        .setColor("Red")
        .setAuthor({
            name: `${member.user.username} is no longer a staff member`,
            iconURL: member.displayAvatarURL()
        })
        .setDescription(`${member} triggered the rule at ${strikeCount} strikes and was kicked out of the staff team.`)
        .setTimestamp()
        .setFooter({ text: `Target ID: ${member.id}` });
}

function embedKickDM(guild: Guild, strikeCount: number): EmbedBuilder {
    return new EmbedBuilder()
        .setAuthor({
            name: `You are no longer a staff member in ${guild.name}`,
            iconURL: guild.iconURL({ extension: "png" })!
        })
        .setColor("Red")
        .setDescription(`You got ${strikeCount} strikes which resulted into being kicked out of the staff.`)
        .setFooter({ text: guild.name })
        .setTimestamp();
}

function embedDemote(
    member: GuildMember,
    demotionRole: Role,
    strikeCount: number
): EmbedBuilder {
    return new EmbedBuilder()
        .setColor("Red")
        .setAuthor({
            name: `${member.user.username} has been demoted to ${demotionRole.name}`,
            iconURL: member.displayAvatarURL()
        })
        .setDescription(`${member} triggered the rule at ${strikeCount} strikes and was demoted to ${demotionRole}.`)
        .setTimestamp()
        .setFooter({ text: `Target ID: ${member.id}` })
}

function embedDemoteDM(
    guild: Guild,
    demotionRole: Role,
    strikeCount: number
): EmbedBuilder {
    return new EmbedBuilder()
        .setColor("Red")
        .setAuthor({
            name: `You have been demoted to ${demotionRole.name}`,
            iconURL: guild.iconURL()!
        })
        .setDescription(`You got ${strikeCount} which resulted in a demotion to **${demotionRole.name}**.`)
        .setTimestamp()
        .setFooter({ text: guild.name })
}

async function removeStaff(
    member: GuildMember,
    executor: GuildMember,
    strike: StaffStrike,
    staffRoles: StaffRoles[],
    staffRoleId: string,
    strikeCount: number,
    moderationLogs: TextChannel | null = null
): Promise<void> {
    const rolesToRemove = staffRoles
        .map(row => row.role)
        .filter(id => member.roles.cache.has(id));

    await member.roles.remove([...rolesToRemove, staffRoleId]);
    const embedStrike = embed_strike(executor, member, strike);
    if (moderationLogs) {
        await moderationLogs.send({ embeds: [embedStrike, embedKick(member, strikeCount)] });;
    }
    try {
        await member.send({ embeds: [embedKickDM(member.guild, strikeCount), embedStrike.setTitle("Last strike")] });
    } catch {/* do nothing */ }
    await StaffStrikeRepo.clearStrikedEntries(member.guild.id, member.id); // if the member is kicked out of staff
    // strikes are no longer needed
}

export async function strike_handler(
    striker: GuildMember,
    staff_member: GuildMember,
    strike: StaffStrike
) {
    const guild = staff_member.guild;
    const clientMember = await guild.members.fetchMe();

    if (staff_member.roles.highest.position >= clientMember.roles.highest.position) {
        throw new NoPermissionError("The client lacks permission to strike a higher position staff member.")
    }

    // apply strike
    const newStrike = await StaffStrikeRepo.registerStrike(strike);
    const embedStrike = embed_strike(
        striker,
        staff_member,
        newStrike
    );

    const moderationLogs = await fetchLogsChannel(guild, "moderation");

    const strikeCount = await StaffStrikeRepo.countStrikes(guild.id, staff_member.id);
    const punishmentType = await StaffStrikeRepo.getRulePunishment(guild.id, strikeCount);

    const staffRolesRows = await StaffRolesRepo.getGuildRoles(guild.id);
    if (staffRolesRows.length === 0) {
        throw new EmptyStaffRolesError("Staff roles must be declared before being able to strike a staff member.");
    }

    const staffRole = await fetchStaffRole(guild.client, guild);
    if (!staffRole) {
        throw new NoStaffServerRoleError("A server role for staff must be assigned.");
    }
    if (!staff_member.roles.cache.has(staffRole.id)) {
        throw new NoStaffServerRoleError("The targeted member lacks the staff server role.");
    }

    if (!punishmentType) {
        if (moderationLogs) {
            await moderationLogs.send({ embeds: [embedStrike] });
        }
        return; // no rule found for this count, log only the strike
    }

    if (punishmentType === "kick") {
        await removeStaff(
            staff_member,
            striker,
            newStrike,
            staffRolesRows,
            staffRole.id,
            strikeCount,
            moderationLogs
        );

    } else if (punishmentType === "demote") {
        const orderedStaffRoles = [...staffRolesRows].sort((a, b) => b.position - a.position);
        const currentStaffRole = orderedStaffRoles.find(row => staff_member.roles.cache.has(row.role));

        if (!currentStaffRole) {
            throw new EmptyStaffRolesError("The member does not have a configured staff role.");
        }

        const currentIndex = orderedStaffRoles.indexOf(currentStaffRole);
        const nextStaffRole = orderedStaffRoles[currentIndex + 1] ?? null;

        // a demote at the lowest position results in a kick too
        if (!nextStaffRole) {
            await removeStaff(
                staff_member,
                striker,
                newStrike,
                staffRolesRows,
                staffRole.id,
                strikeCount,
                moderationLogs
            );
        } else {
            const rolesToRemove = staffRolesRows
                .map(row => row.role)
                .filter(id => staff_member.roles.cache.has(id));

            await staff_member.roles.add(nextStaffRole.role);
            await staff_member.roles.remove(rolesToRemove);

            const demotionRole = await fetchGuildRole(guild, nextStaffRole.role);

            if (demotionRole) {
                if (moderationLogs) {
                    await moderationLogs.send({
                        embeds: [embedStrike, embedDemote(staff_member, demotionRole, strikeCount)]
                    });
                }

                try {
                    await staff_member.send({
                        embeds: [
                            embedDemoteDM(guild, demotionRole, strikeCount),
                            embedStrike.setTitle("Last strike")
                        ]
                    });
                } catch {/* do nothing */ }
            }
        }
    }
}