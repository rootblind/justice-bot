import { PermissionFlagsBits, SlashCommandBuilder, MessageFlags, EmbedBuilder, Guild, GuildMember } from "discord.js";
import { ChatCommand } from "../../Interfaces/command.js";
import { fetchGuildMember } from "../../utility_modules/discord_helpers.js";

const avatarCommand: ChatCommand = {
    data: new SlashCommandBuilder()
        .setName('avatar')
        .setDescription('Take a look at someone\'s avatar!')
        .addUserOption(option =>
            option.setName('member')
                .setDescription('The member you want to take a look at.')
        )
        .addStringOption(option =>
            option.setName("profile")
                .setDescription("Whether to display the global or server avatar.")
                .addChoices(
                    {
                        name: "Server",
                        value: "server"
                    },
                    {
                        name: "Global",
                        value: "global"
                    }
                )
        )
        .toJSON(),
    metadata: {
        cooldown: 5,
        userPermissions: [],
        botPermissions: [PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks],
        scope: "global",
        category: "Miscellaneous"
    },
    async execute(interaction) {
        const guild = interaction.guild as Guild;
        const interactionUser = interaction.user;
        const user = interaction.options.getUser('member') ?? interactionUser;
        const profile = interaction.options.getString("profile") ?? "server";
        const member: GuildMember | null = await fetchGuildMember(guild, user.id);
        if (member === null) {
            await interaction.reply({
                flags: MessageFlags.Ephemeral, embeds: [
                    new EmbedBuilder()
                        .setColor("Red")
                        .setTitle("Invalid input")
                        .setDescription("The user provided is not a member of this server.")
                ]
            });
            return;
        }

        const avatarEmbed = new EmbedBuilder()
            .setColor("Random")
            .setFooter({ text: `Requested by ${interaction.user.username}.` });


        if (profile === "global") {
            avatarEmbed
                .setAuthor({
                    name: `${member.user.username}'s avatar`,
                    iconURL: member.user.displayAvatarURL({ extension: 'png' })
                })
                .setImage(member.user.displayAvatarURL({ extension: 'png', size: 1024 }))
        } else {
            avatarEmbed
                .setAuthor({ name: `${member.displayName}'s avatar`, iconURL: member.displayAvatarURL({ extension: 'png' }) })
                .setImage(member.displayAvatarURL({ extension: 'png', size: 1024 }))
        }

        await interaction.reply({ embeds: [avatarEmbed] });
    }
}

export default avatarCommand;