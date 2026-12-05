const { AttachmentBuilder, MessageType } = require('discord.js');
const { createCanvas, Image } = require('@napi-rs/canvas');
const { request } = require('undici');
const { PROTECTED_ACCOUNT_IDS } = require('./config');

async function checkMentionScreenshot(message, client) {
    // التخطي التلقائي إذا كانت الرسالة من بوت، أو في الخاص
    if (message.author.bot || !message.guild) return;

    const mentionedTargetId = PROTECTED_ACCOUNT_IDS.find(id => message.mentions.has(id));
    if (!mentionedTargetId) return;

    // تخطي الرسالة إذا كانت ردًا تلقائيًا (Reply)
    if (message.type === MessageType.Reply) return;

    try {
      // جلب البيانات الحقيقية
      const displayName = message.member?.displayName || message.author.username;
      const username = message.author.username;
      const cleanContent = message.cleanContent; 
      
      const timeStr = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      });
      const dateStr = `Today at ${timeStr}`;

      // أبعاد لوحة الرسم
      const width = 750;
      const height = 150;
      const canvas = createCanvas(width, height);
      const ctx = canvas.getContext('2d');

      ctx.fillStyle = '#313338';
      ctx.fillRect(0, 0, width, height);

      const avatarUrl = message.author.displayAvatarURL({ extension: 'png', size: 128 });
      const { body } = await request(avatarUrl);
      const avatarBuffer = await body.arrayBuffer();
      
      const img = new Image();
      img.src = Buffer.from(avatarBuffer);

      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('Failed to load avatar.'));
      });

      const avatarCanvas = createCanvas(width, height);
      const avatarCtx = avatarCanvas.getContext('2d');
      avatarCtx.drawImage(img, 33, 43, 64, 64);

      ctx.save();
      ctx.beginPath();
      ctx.arc(65, 75, 32, 0, Math.PI * 2, true);
      ctx.closePath();
      ctx.clip(); 
      
      ctx.drawImage(avatarCanvas, 0, 0);
      ctx.restore(); 

      const globalFontStack = '"Segoe UI", "Segoe UI Emoji", "Microsoft YaHei", "Malgun Gothic", "Arial", sans-serif';

      ctx.font = `bold 20px ${globalFontStack}`;
      ctx.fillStyle = '#f2f3f5';
      ctx.fillText(displayName, 115, 62);
      const displayNameWidth = ctx.measureText(displayName).width;

      ctx.font = `15px ${globalFontStack}`;
      ctx.fillStyle = '#b5bac1';
      ctx.fillText(username, 125 + displayNameWidth, 61);
      const usernameWidth = ctx.measureText(username).width;

      ctx.font = `13px ${globalFontStack}`;
      ctx.fillStyle = '#949ba4';
      ctx.fillText(dateStr, 140 + displayNameWidth + usernameWidth, 60);

      ctx.font = `17px ${globalFontStack}`;
      ctx.fillStyle = '#dbdee1';
      ctx.fillText(cleanContent, 115, 98);

      // تحويل اللوحة وإرسالها
      const buffer = await canvas.encode('png');
      const attachment = new AttachmentBuilder(buffer, { name: 'mention-screenshot.png' });

      const targetUser = await client.users.fetch(mentionedTargetId).catch(() => null);
      if (targetUser) {
        await targetUser.send({
          content: `🔔 **منشن جديد صريح لك في سيرفر:** __${message.guild.name}__ | في روم: ${message.channel}`,
          files: [attachment]
        });
      }

    } catch (error) {
      console.error('[Mention Screenshot Error]:', error);
    }
}

module.exports = { checkMentionScreenshot };