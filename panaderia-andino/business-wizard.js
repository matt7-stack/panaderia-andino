'use strict';
/*
 * Business registration wizard. Keeps the existing form fields and their
 * listeners (plan catalogue, quote generation and server validations) intact.
 * The backend remains authoritative for prices and commercial entitlements.
 */
(() => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const money = value => 'Gs. ' + Math.round(Number(value || 0)).toLocaleString('es-PY');
  let initialized = false;

  const start = () => {
    const modal = $('#simpleModal');
    if (!modal || initialized) return;
    initialized = true;
    modal.addEventListener('shown.bs.modal', () => {
      const fields = $('#simpleModalFields');
      if (!fields || !$('#businessLicensePlan', fields) || $('#businessWizard', fields)) return;
      const form = $('#simpleForm');
      const submit = $('button[type="submit"]', form);
      const title = $('#simpleModalTitle');
      if (title) title.textContent = 'Crear negocio · Asistente';
      const wizard = document.createElement('div');
      wizard.id = 'businessWizard';
      wizard.innerHTML = `
        <div class="business-wizard-progress" aria-label="Progreso de creación">
          <span data-wizard-progress="0">1. Negocio</span>
          <span data-wizard-progress="1">2. Licencia</span>
          <span data-wizard-progress="2">3. Módulos</span>
          <span data-wizard-progress="3">4. Cotización</span>
        </div>
        <section data-wizard-page="0"><h4>Datos del negocio</h4></section>
        <section data-wizard-page="1" hidden>
          <h4>Elegí el plan y la activación</h4>
          <fieldset class="business-wizard-modes">
            <legend>Modalidad de activación</legend>
            <label><input type="radio" name="businessActivationMode" value="pending" checked> Crear con licencia pendiente</label>
            <label><input type="radio" name="businessActivationMode" value="trial"> Activar prueba gratuita</label>
            <label><input type="radio" name="businessActivationMode" value="commercial"> Activar licencia comercial</label>
          </fieldset>
          <div id="businessCommercialDurationWrap" hidden>
            <label for="businessCommercialDuration">Vigencia comercial</label>
            <select id="businessCommercialDuration" class="form-select">
              <option value="monthly">Mensual</option>
              <option value="year_1">12 meses</option>
            </select>
          </div>
          <p class="small text-muted mt-2">El plan y sus importes se leen del catálogo comercial actual.</p>
        </section>
        <section data-wizard-page="2" hidden>
          <h4>Elegí los módulos adicionales</h4>
          <p class="small text-muted">Podés elegir todos los módulos activos e implementados que el plan no incluye. Los incluidos no se cobran nuevamente.</p>
          <button id="businessSelectAllExtras" type="button" class="btn btn-outline-bakery btn-sm mb-3">Seleccionar todos los disponibles</button>
          <div id="businessWizardLiveQuote" class="business-wizard-mini" aria-live="polite">Cotización: seleccioná los módulos.</div>
        </section>
        <section data-wizard-page="3" hidden>
          <h4>Revisá la cotización</h4>
          <label id="businessCommercialConfirmWrap" class="form-check mt-3" hidden>
            <input id="businessCommercialConfirmed" class="form-check-input" type="checkbox">
            <span class="form-check-label">Confirmo el plan, los módulos e importes y autorizo activar la licencia comercial.</span>
          </label>
          <p id="businessWizardNotice" class="small text-muted mt-2"></p>
        </section>
        <nav class="business-wizard-actions" aria-label="Pasos para registrar el negocio">
          <button id="businessWizardBack" type="button" class="btn btn-outline-secondary">Anterior</button>
          <button id="businessWizardNext" type="button" class="btn btn-bakery">Continuar</button>
        </nav>`;
      const pages = $$('[data-wizard-page]', wizard);
      const place = (selector, i, parent) => {
        const el = $(selector, fields);
        const node = el?.closest(parent);
        if (node) pages[i].appendChild(node);
      };
      place('#simpleName', 0, '.simple-modal-field');
      place('#businessInitialVersion', 0, '.simple-modal-field');
      place('#businessIndustry', 0, '.row');
      place('#simpleAddress', 0, '.row');
      const setup = $('#businessLicenseSetupWrap', fields);
      if (setup) {
        const planRow = $(':scope > .row', setup);
        if (planRow) pages[1].appendChild(planRow);
        pages[2].appendChild(setup);
      }
      place('#businessTrialWrap', 1, '#businessTrialWrap');
      place('#businessModulesPicker', 2, '.simple-modal-field');
      const summary = $('#businessLicensePricingSummary', fields);
      if (summary) pages[3].insertBefore(summary, $('#businessCommercialConfirmWrap', wizard));
      const quote = $('#businessQuoteWrap', fields);
      if (quote) pages[3].insertBefore(quote, $('#businessCommercialConfirmWrap', wizard));
      fields.appendChild(wizard);
      const trial = $('#businessActivateTrial', fields);
      const trialWrapper = $('#businessTrialWrap', fields);
      if (trial) trial.closest('.form-check')?.setAttribute('hidden', '');
      if (trialWrapper) trialWrapper.hidden = true;
      const mode = () => $('input[name="businessActivationMode"]:checked', wizard)?.value || 'pending';
      let step = 0;
      const render = () => {
        pages.forEach((section, i) => section.hidden = i !== step);
        $$('[data-wizard-progress]', wizard).forEach((label, i) => label.classList.toggle('is-current', i === step));
        $('#businessWizardBack', wizard).hidden = step === 0;
        $('#businessWizardNext', wizard).hidden = step === 3;
        submit.hidden = step !== 3;
        $('#businessCommercialConfirmWrap', wizard).hidden = mode() !== 'commercial';
        $('#businessCommercialDurationWrap', wizard).hidden = mode() !== 'commercial';
        $('#businessWizardNotice', wizard).textContent = mode() === 'commercial'
          ? 'La licencia se activará al confirmar; MATTSYSTEM validará los importes reales del catálogo. No registra pagos automáticamente.'
          : mode() === 'trial'
            ? 'Solo se habilitan los módulos incluidos en el plan durante la prueba gratuita.'
            : 'Se creará sin licencia activa. Los adicionales quedarán pendientes hasta contratarlos.';
        if (step >= 2) refreshQuote();
      };
      const refreshQuote = () => {
        const calculate = window.__mattsystemUpdateBusinessPricingSummary;
        if (typeof calculate !== 'function') return;
        const price = calculate();
        if (!price) return;
        $('#businessWizardLiveQuote', wizard).textContent =
          'Alta inicial: ' + money(price.initial) + ' · Mensualidad: ' + money(price.monthly) +
          ' · Primer año estimado: ' + money(price.firstYear);
      };
      const selectedPlan = () => $('#businessLicensePlan', fields)?.value || 'basic';
      const checkDependency = (name, needed) => {
        const p = $('#businessCoreExtraPicker', fields);
        const dependent = $('[data-business-core-extra="' + name + '"]', p);
        if (!dependent?.checked) return;
        const required = $('[data-business-core-extra="' + needed + '"]', p);
        if (required && !required.disabled) required.checked = true;
      };
      $('#businessSelectAllExtras', wizard).addEventListener('click', () => {
        if (mode() === 'trial') return;
        $$('[data-business-core-extra],[data-business-addon]', fields)
          .forEach(el => { if (!el.disabled) el.checked = true; });
        refreshQuote();
        const confirmed = $('#businessCommercialConfirmed', wizard);
        if (confirmed) confirmed.checked = false;
        delete fields.dataset.quotationId;
        const preview = $('#businessQuotePreview', fields);
        if (preview) preview.textContent = 'La selección cambió. Generá una nueva cotización si querés vincularla.';
      });
      wizard.addEventListener('change', event => {
        if (event.target.matches('input[name="businessActivationMode"]')) {
          const requested = mode();
          if (requested === 'trial' && (!trial || trial.disabled)) {
            $('input[name="businessActivationMode"][value="pending"]', wizard).checked = true;
            alert('Las pruebas gratuitas no están habilitadas o todavía no se cargó su configuración.');
            render();
            return;
          }
          if (trial) {
            trial.checked = requested === 'trial';
            trial.dataset.userConfirmed = requested === 'trial' ? 'true' : 'false';
            trial.dispatchEvent(new Event('change', { bubbles: true }));
          }
          if (trialWrapper) trialWrapper.hidden = requested !== 'trial';
          $('#businessCommercialConfirmed', wizard).checked = false;
          render();
        }
        if (event.target.matches('[data-business-core-extra],[data-business-addon]')) {
          ['sales','inventory','purchases','recipes','production'].forEach(key => checkDependency(key,'products'));
          checkDependency('users','employees');
          $('#businessCommercialConfirmed', wizard).checked = false;
          delete fields.dataset.quotationId;
          queueMicrotask(refreshQuote);
        }
        if (event.target.matches('#businessLicensePlan,#businessIncludeConfiguration,#businessConfigurationPlan')) {
          $('#businessCommercialConfirmed', wizard).checked = false;
          queueMicrotask(refreshQuote);
        }
      });
      $('#businessWizardBack', wizard).addEventListener('click', () => { step = Math.max(0, step - 1); render(); });
      $('#businessWizardNext', wizard).addEventListener('click', () => {
        if (step === 0 && !String($('#simpleName', fields)?.value || '').trim()) {
          $('#simpleName', fields)?.focus();
          return;
        }
        if (step === 1 && !selectedPlan()) return;
        step = Math.min(3, step + 1);
        render();
      });
      // Prevent Enter/accidental form submission before final review.
      const preventEarlySubmit = event => {
        if (step !== 3 && $('#businessWizard', fields)) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      };
      form.addEventListener('submit', preventEarlySubmit, true);
      modal.addEventListener('hidden.bs.modal', () => form.removeEventListener('submit', preventEarlySubmit, true), { once: true });
      render();
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
