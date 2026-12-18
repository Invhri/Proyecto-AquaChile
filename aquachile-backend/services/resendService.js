const { Resend } = require('resend');
const fs = require('fs');
const path = require('path');
require('dotenv').config();

class ResendService {
  constructor(apiKey = process.env.RESEND_API_KEY) {
    this.apiKey = apiKey;
    this.from = process.env.RESEND_FROM_EMAIL || 'onboarding@resend.dev';
  }

  async sendEmail({ to, subject, name, message }) {
    return this.sendTemplateEmail({
      to,
      subject,
      templateName: 'ConfirmacionPostulacion.html',
      variables: { name, message },
    });
  }

  async sendInterviewEmail({ to, candidateName, evaluatorName, cargo, fecha, hora }) {
    return this.sendBestEffortEmail({
      to,
      subject: 'Detalles de tu evaluación - AquaChile',
      templateName: 'EntrevistaAgendada.html',
      variables: { candidateName, evaluatorName, cargo, fecha, hora },
    }, 'la entrevista');
  }

  async sendNonSelectionEmail({ to, candidateName }) {
    return this.sendBestEffortEmail({
      to,
      subject: 'Actualización sobre tu postulación - AquaChile',
      templateName: 'PostulacionNoSeleccionada.html',
      variables: { candidateName },
    }, 'de no selección');
  }

  async sendSelectionEmail({ to, candidateName, cargo }) {
    return this.sendBestEffortEmail({
      to,
      subject: 'Felicitaciones por tu selección - AquaChile',
      templateName: 'PostulacionSeleccionada.html',
      variables: { candidateName, cargo },
    }, 'de selección');
  }

  async sendBestEffortEmail(email, description) {
    try {
      await this.sendTemplateEmail(email);
      return true;
    } catch (error) {
      console.error(
        `No se pudo enviar el correo ${description}:`,
        error instanceof Error ? error.message : String(error)
      );
      return false;
    }
  }

  async sendTemplateEmail({ to, subject, templateName, variables }) {
    if (!this.apiKey) {
      throw new Error('RESEND_API_KEY no está configurada');
    }

    const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[character]);

    const templatePath = path.join(__dirname, '../templates', templateName);
    let htmlContent = fs.readFileSync(templatePath, 'utf-8');

    htmlContent = htmlContent.replace(/\{\{(\w+)\}\}/g, (placeholder, key) => (
      escapeHtml(variables[key] === undefined ? '' : variables[key])
    ));

    const { data, error } = await new Resend(this.apiKey).emails.send({
      from: this.from,
      to: [to],
      subject,
      html: htmlContent,
    });

    if (error) {
      throw new Error(error.message || 'Resend rechazó el correo.');
    }
    return data;
  }
}

module.exports = new ResendService();