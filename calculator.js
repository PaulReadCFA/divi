/**
 * calculator.js - Dividend Discount Model Calculator
 */
import { state, setState, subscribe } from './modules/state.js';
import { calculateAllModels } from './modules/calculations.js';
import { renderResults } from './modules/results.js';
import { renderChart, destroyChart } from './modules/chart.js';
import { renderTable } from './modules/table.js';
import { renderEquations } from './modules/equations.js';
import { $, listen, debounce, clampNumericInputLength, NUMERIC_INPUT_MAX_CHARS, formatCurrencySpeech } from './modules/utils.js';
import {
  validateAll,
  validateField,
  updateFieldError,
  updateValidationSummary,
  hasErrors,
  getRelevantFields,
} from './modules/validation.js';
import { allFinite } from './validation-ui.js';
import {
  applyChartTableVisibility,
  updateToggleButtonStates,
  announceView,
  VIEW_ANNOUNCEMENTS,
  announceResult,
  clearResultAnnouncement,
} from './view-toggle.js';

/* ---------- INITIALIZATION ---------- */
function init() {
  // Check narrow screen FIRST before setting up anything else
  const initialNarrowCheck = window.innerWidth < 768;
  if (initialNarrowCheck) {
    document.body.classList.add('force-table');
    setState({ view: 'table' });
  }
  
  setupInputs();
  setupModelSelector();
  setupViewToggle();
  subscribe(updateAll);

  // Set initial model to 'constant' - applies button state, hides irrelevant inputs,
  // validates and runs calculations
  selectModel('constant');
  
  // Run narrow detection after initial setup
  detectNarrowScreen();
  window.addEventListener('resize', debounce(detectNarrowScreen, 200));

  // Setup skip links
  setupSkipLinks();
  runSelfTests();
}

function switchView(view) {
  const isForced = document.body.classList.contains('force-table');
  
  if (isForced && view === 'chart') {
    return;
  }

  const changed = state.view !== view;
  setState({ view });
  if (changed) announceView(VIEW_ANNOUNCEMENTS[view]);
}

/* ---------- SKIP LINKS ---------- */
function setupSkipLinks() {
  const skipLinks = document.querySelectorAll('.skip-link');
  
  skipLinks.forEach(link => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const targetId = link.getAttribute('href').substring(1);
      const target = document.getElementById(targetId);
      
      if (!target) return;
      
      if (targetId === 'data-table') {
        switchView('table');
        
        setTimeout(() => {
          const tableContainer = document.getElementById('table-container');
          if (tableContainer) {
            tableContainer.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
          
          setTimeout(() => {
            const tableBtn = document.getElementById('view-table-btn');
            if (tableBtn) {
              tableBtn.focus();
            }
          }, 500);
        }, 100);
      } else {
        target.focus();
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });
}

/* ---------- INPUTS ---------- */
function setupInputs() {
  const fields = ['D0', 'required', 'gConst', 'gShort', 'gLong', 'shortYears'];

  fields.forEach(id => {
    const el = $(`#${id}`);
    if (!el) return;

    const handler = debounce(() => {
      const raw = el.value.trim();
      const val = raw === '' ? NaN : Number(raw);

      const candidate = { ...state.inputs, [id]: val };
      const relevantFields = getRelevantFields(state.selectedModel);
      const errors = validateAll(candidate, relevantFields);

      fields.forEach(f => {
        updateFieldError(f, errors[f]);
      });

      updateValidationSummary(errors);

      setState({ inputs: candidate, errors });

      updateCalculations();
    }, 300);

    const onInput = () => {
      clampNumericInputLength(el, NUMERIC_INPUT_MAX_CHARS);
      handler();
    };
    /* input and change cover a real edit. blur would refresh again when the
       value is unchanged, hiding the equations and dropping keyboard focus. */
    listen(el, 'input', onInput);
    listen(el, 'change', onInput);
  });
}

/* ---------- CALCULATIONS ---------- */

// Headline only: the value per share for the selected model. When all three
// models are shown, each is named so the figures can be told apart.
const MODEL_SPEECH_NAMES = {
  constant: 'Constant dividend',
  growth: 'Constant dividend growth',
  changing: 'Changing dividend growth',
};

function announceHeadline(calculations, modelKeys) {
  const parts = modelKeys.map(
    (key) => `${MODEL_SPEECH_NAMES[key]}, ${formatCurrencySpeech(calculations[key].price)}`
  );
  announceResult(`Value per share. ${parts.join('. ')}.`);
}

function updateCalculations() {
  const { inputs, errors } = state;
  if (hasErrors(errors)) {
    setState({ calculations: null });
    clearResultAnnouncement();
    return;
  }

  try {
    const calculations = calculateAllModels({
      D0: inputs.D0,
      required: inputs.required / 100,
      gConst: inputs.gConst / 100,
      gShort: inputs.gShort / 100,
      gLong: inputs.gLong / 100,
      shortYears: inputs.shortYears,
    });
    const modelKeys = state.selectedModel === 'all'
      ? ['constant', 'growth', 'changing']
      : [state.selectedModel];
    if (!allFinite(...modelKeys.map((key) => calculations[key]?.price))) {
      setState({ calculations: null });
      clearResultAnnouncement();
      return;
    }
    setState({ calculations });
    announceHeadline(calculations, modelKeys);
  } catch (e) {
    console.error(e);
    setState({ calculations: null });
    clearResultAnnouncement();
  }
}

/* ---------- MODEL SELECTOR ---------- */
function setupModelSelector() {
  const modelButtons = [
    { id: 'model-all-btn', model: 'all' },
    { id: 'model-constant-btn', model: 'constant' },
    { id: 'model-growth-btn', model: 'growth' },
    { id: 'model-changing-btn', model: 'changing' }
  ];

  modelButtons.forEach(({ id, model }) => {
    const btn = $(`#${id}`);
    if (!btn) return;
    listen(btn, 'click', () => selectModel(model));
  });
}

function selectModel(model) {
  document.querySelectorAll('.model-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.model === model);
    btn.setAttribute('aria-pressed', btn.dataset.model === model);
  });
  
  // Show/hide inputs based on selected model
  document.querySelectorAll('.input-inline[data-models]').forEach(row => {
    const models = row.getAttribute('data-models');
    if (!models) {
      row.style.display = '';
      return;
    }
    
    const modelList = models.split(' ');
    const shouldShow = model === 'all' ? modelList.length > 0 : modelList.includes(model);
    row.style.display = shouldShow ? '' : 'none';
  });

  // Show only the relevant formula box (all three visible when 'all' is selected)
  const equationsGrid = document.querySelector('.model-equations-grid');
  document.querySelectorAll('.formula-box').forEach(box => {
    if (model === 'all') {
      box.style.display = '';
    } else {
      box.style.display = box.classList.contains(model) ? '' : 'none';
    }
  });
  if (equationsGrid) {
    equationsGrid.classList.toggle('single-model', model !== 'all');
  }
  
  setState({ selectedModel: model });
  
  // Re-validate only fields relevant to the selected model
  const relevantFields = getRelevantFields(model);
  const newErrors = {};
  
  relevantFields.forEach(field => {
    const error = validateField(field, state.inputs[field], state.inputs);
    if (error) newErrors[field] = error;
  });
  
  setState({ errors: newErrors });
  
  const allFields = ['D0', 'required', 'gConst', 'gShort', 'gLong', 'shortYears'];
  allFields.forEach(field => {
    updateFieldError(field, newErrors[field] || null);
  });
  
  updateValidationSummary(newErrors);
  
  updateCalculations();
}

/* ---------- VIEW TOGGLE ---------- */
function setupViewToggle() {
  const chartBtn = $('#view-chart-btn');
  const tableBtn = $('#view-table-btn');

  updateButtonStates();

  if (chartBtn) {
    chartBtn.addEventListener('click', (e) => {
      const isForced = document.body.classList.contains('force-table');
      
      if (isForced || chartBtn.disabled) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        
        // Animate only if motion is acceptable
        const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (tableBtn && !prefersReducedMotion) {
          tableBtn.style.transition = 'transform 0.2s ease';
          tableBtn.style.transform = 'scale(1.05)';
          setTimeout(() => {
            tableBtn.style.transform = 'scale(1)';
          }, 200);
        }
        
        switchView('table');
        updateButtonStates();
        
        return false;
      }
      
      switchView('chart');
      updateButtonStates();
    }, true);
  }

  listen(tableBtn, 'click', () => {
    switchView('table');
    updateButtonStates();
  });

  [chartBtn, tableBtn].forEach(btn => {
    if (!btn) return;
    
    btn.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const next = btn === chartBtn ? tableBtn : chartBtn;
        next.focus();
        switchView(next.id === 'view-chart-btn' ? 'chart' : 'table');
        updateButtonStates();
      }
    });
  });
}

function updateButtonStates() {
  const chartBtn = $('#view-chart-btn');
  const tableBtn = $('#view-table-btn');
  const isForced = document.body.classList.contains('force-table');
  const currentView = isForced ? 'table' : state.view;

  if (!chartBtn || !tableBtn) return;

  updateToggleButtonStates({
    chartBtn,
    tableBtn,
    showingChart: currentView === 'chart',
    forceTable: isForced,
  });
}

/* ---------- NARROW SCREEN ---------- */
function detectNarrowScreen() {
  const narrow = window.innerWidth < 768;
  const helper = $('#chart-helper-text');
  const chartBtn = $('#view-chart-btn');
  
  if (narrow) {
    document.body.classList.add('force-table');
    if (state.view !== 'table') {
      switchView('table');
    }
    if (helper) helper.style.display = 'block';
    if (chartBtn) chartBtn.setAttribute('aria-describedby', 'chart-helper-text');
  } else {
    document.body.classList.remove('force-table');
    if (helper) helper.style.display = 'none';
    if (chartBtn) chartBtn.removeAttribute('aria-describedby');
  }
  
  updateButtonStates();
}

/* ---------- UPDATE ALL ---------- */
function updateAll(s) {
  if (!s.calculations) {
    clearCalculatedViews();
    return;
  }

  renderEquations(s.inputs, s.calculations);
  renderResults(s.calculations, s.selectedModel);
  
  const isForced = document.body.classList.contains('force-table');
  const actualView = isForced ? 'table' : s.view;

  const chartContainer = $('#chart-container');
  const tableContainer = $('#table-container');
  
  if (!chartContainer || !tableContainer) return;

  renderTable(s.calculations, s.selectedModel);
  
  applyChartTableVisibility({
    chartEl: chartContainer,
    tableEl: tableContainer,
    canvas: $('#chart'),
    showChart: actualView === 'chart' && !isForced,
  });
  const chartPointAnnouncement = $('#chart-point-announcement');
  if (chartPointAnnouncement) {
    if (actualView === 'chart' && !isForced) {
      chartPointAnnouncement.textContent = '';
      chartPointAnnouncement.removeAttribute('aria-hidden');
    } else {
      chartPointAnnouncement.setAttribute('aria-hidden', 'true');
      chartPointAnnouncement.textContent = '';
    }
  }

  if (actualView === 'chart' && !isForced) {
    renderChart(s.calculations, s.selectedModel);
  } else {
    destroyChart();
  }
  
  updateButtonStates();
}

function clearCalculatedViews() {
  destroyChart();

  const results = $('#results-content');
  if (results) results.innerHTML = '';

  document.querySelectorAll('.formula-box .equation-container').forEach(container => {
    container.innerHTML = '';
  });

  const table = $('#data-table');
  if (table) table.innerHTML = '';

  const legend = $('#chart-legend');
  if (legend) legend.innerHTML = '';
}

/* ---------- START ---------- */
function logSelfTest(name, passed, detail) {
  if (passed) console.log(`✓ ${name}`);
  else console.warn(`✗ ${name}${detail ? ': ' + detail : ''}`);
}

function runSelfTests() {
  console.log('Running self-tests...');
  const models = calculateAllModels({
    D0: 5,
    required: 0.10,
    gConst: 0.05,
    gShort: 0.08,
    gLong: 0.03,
    shortYears: 5,
  });
  logSelfTest('Defaults (constant) → P = 50', Math.abs(models.constant.price - 50) < 1e-9, `got ${models.constant.price}`);
  logSelfTest('Growth model P = 105', Math.abs(models.growth.price - 105) < 1e-9, `got ${models.growth.price}`);
  logSelfTest('Valid outputs are finite', Number.isFinite(models.constant.price) && Number.isFinite(models.growth.price));

  const empty = validateAll({ D0: NaN, required: 10 }, getRelevantFields('constant'));
  logSelfTest('Empty dividend is required', Boolean(empty.D0));

  const range = validateAll({ D0: 1001, required: 10 }, getRelevantFields('constant'));
  logSelfTest('Dividend above max is rejected', Boolean(range.D0));

  const singularity = validateAll(
    { D0: 5, required: 10, gConst: 10 },
    getRelevantFields('growth')
  );
  logSelfTest('g ≥ r is rejected on the growth model', Boolean(singularity.gConst));

  const invalidGrowth = calculateAllModels({
    D0: 5, required: 0.10, gConst: 0.10, gShort: 0.08, gLong: 0.03, shortYears: 5
  });
  logSelfTest('g ≥ r produces a non-finite growth price', !Number.isFinite(invalidGrowth.growth.price));

  console.log('Self-tests complete');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}