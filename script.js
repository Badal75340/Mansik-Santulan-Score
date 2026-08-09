(() => {
  "use strict";

  const API_BASE = "https://mansik-santulan-score-hrfy.onrender.com";
  const PREDICT_ENDPOINT = `${API_BASE}/predict`;
  const GAUGE_CIRCUMFERENCE = 314; // matches the semicircle path length in index.html

  const form = document.getElementById("predict-form");
  const submitBtn = document.getElementById("submit-btn");

  const stateIdle = document.getElementById("state-idle");
  const stateLoading = document.getElementById("state-loading");
  const stateResult = document.getElementById("state-result");
  const stateError = document.getElementById("state-error");

  const gaugeFill = document.getElementById("gauge-fill");
  const scoreNumber = document.getElementById("score-number");
  const scoreBand = document.getElementById("score-band");
  const scoreContext = document.getElementById("score-context");
  const errorCopy = document.getElementById("error-copy");

  const resetBtn = document.getElementById("reset-btn");
  const errorRetryBtn = document.getElementById("error-retry-btn");

  /* ------------------------------------------------
     Segmented "Perceived stress level" control
     (this is the part that was completely missing)
  ------------------------------------------------ */
  const stressGroup = document.getElementById("stress_level_group");
  const stressInput = document.getElementById("stress_level");

  stressGroup.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      stressGroup.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      stressInput.value = btn.dataset.value;
      clearFieldError("stress_level");
    });
  });

  /* ------------------------------------------------
     Field-level validation rules (mirrors main.py's StudentData)
  ------------------------------------------------ */
  const rules = {
    age: (v) => (v === "" || isNaN(v) ? "Enter an age." : v < 10 || v > 100 ? "Must be between 10 and 100." : ""),
    gender: (v) => (v ? "" : "Choose a gender."),
    country: (v) => (v.trim() ? "" : "Enter a country."),
    academic_level: (v) => (v ? "" : "Choose an academic level."),
    most_used_platform: (v) => (v ? "" : "Choose a platform."),
    purpose_of_use: (v) => (v ? "" : "Choose a purpose."),
    avg_daily_usage_hours: (v) => (v === "" || isNaN(v) ? "Required." : v < 0 || v > 24 ? "Must be 0–24." : ""),
    daily_unlocks: (v) => (v === "" || isNaN(v) ? "Required." : v < 0 ? "Must be 0 or more." : ""),
    study_hours: (v) => (v === "" || isNaN(v) ? "Required." : v < 0 || v > 24 ? "Must be 0–24." : ""),
    physical_activity_hours: (v) => (v === "" || isNaN(v) ? "Required." : v < 0 || v > 24 ? "Must be 0–24." : ""),
    sleep_hours_per_night: (v) => (v === "" || isNaN(v) ? "Required." : v < 0 || v > 24 ? "Must be 0–24." : ""),
    stress_level: (v) => (v ? "" : "Choose a stress level."),
  };

  function fieldWrapperFor(name) {
    if (name === "stress_level") return stressInput.closest(".field");
    const el = form.elements[name];
    return el ? el.closest(".field") : null;
  }

  function setFieldError(name, message) {
    const wrapper = fieldWrapperFor(name);
    if (!wrapper) return;
    const errorEl = wrapper.querySelector(`.error-msg[data-for="${name}"]`);
    if (message) {
      wrapper.classList.add("field-error");
      if (errorEl) errorEl.textContent = message;
    } else {
      wrapper.classList.remove("field-error");
      if (errorEl) errorEl.textContent = "";
    }
  }

  function clearFieldError(name) {
    setFieldError(name, "");
  }

  function validateAll(payload) {
    let firstInvalid = null;
    let valid = true;
    Object.entries(rules).forEach(([name, check]) => {
      const message = check(payload[name] !== undefined ? payload[name] : "");
      setFieldError(name, message);
      if (message) {
        valid = false;
        if (!firstInvalid) firstInvalid = name;
      }
    });
    return { valid, firstInvalid };
  }

  /* ------------------------------------------------
     Collect payload matching StudentData schema (snake_case)
  ------------------------------------------------ */
  function collectPayload() {
    const fd = new FormData(form);
    const num = (key) => (fd.get(key) === "" || fd.get(key) === null ? "" : Number(fd.get(key)));
    return {
      age: num("age"),
      gender: fd.get("gender") || "",
      country: (fd.get("country") || "").trim(),
      academic_level: fd.get("academic_level") || "",
      most_used_platform: fd.get("most_used_platform") || "",
      purpose_of_use: fd.get("purpose_of_use") || "",
      avg_daily_usage_hours: num("avg_daily_usage_hours"),
      daily_unlocks: num("daily_unlocks"),
      study_hours: num("study_hours"),
      physical_activity_hours: num("physical_activity_hours"),
      sleep_hours_per_night: num("sleep_hours_per_night"),
      stress_level: fd.get("stress_level") || "",
    };
  }

  /* ------------------------------------------------
     Backend 422 error mapping -> field messages
  ------------------------------------------------ */
  function applyServerValidationErrors(detailArray) {
    if (!Array.isArray(detailArray)) return false;
    let mapped = false;
    detailArray.forEach((err) => {
      const field = err.loc && err.loc[err.loc.length - 1];
      if (field && rules[field]) {
        setFieldError(field, err.msg || "Invalid value.");
        mapped = true;
      }
    });
    return mapped;
  }

  /* ------------------------------------------------
     Panel state switching (idle / loading / result / error)
  ------------------------------------------------ */
  function showState(state) {
    [stateIdle, stateLoading, stateResult, stateError].forEach((el) => (el.hidden = true));
    state.hidden = false;
  }

  function toneForScore(score) {
    if (score >= 7.5) {
      return {
        band: "Steady and well-supported",
        copy: "Your inputs point to strong balance across screen time, rest, and movement. Keep the rhythm that's working for you.",
      };
    }
    if (score >= 5) {
      return {
        band: "Holding steady",
        copy: "There's a reasonable balance here, with some room to breathe. Small adjustments to sleep or screen time could help.",
      };
    }
    if (score >= 2.5) {
      return {
        band: "Worth a closer look",
        copy: "A few habits may be pulling on your wellbeing. Consider easing screen time or protecting more rest.",
      };
    }
    return {
      band: "Please be gentle with yourself",
      copy: "This signal suggests real strain. Consider talking to someone you trust or a mental health professional.",
    };
  }

  function showResult(score) {
    const clamped = Math.max(0, Math.min(10, score));
    const pct = clamped / 10;
    const offset = GAUGE_CIRCUMFERENCE * (1 - pct);
    const tone = toneForScore(clamped);

    scoreNumber.textContent = score.toFixed(1);
    scoreBand.textContent = tone.band;
    scoreContext.textContent = tone.copy;

    showState(stateResult);

    gaugeFill.style.transition = "none";
    gaugeFill.style.strokeDashoffset = String(GAUGE_CIRCUMFERENCE);
    requestAnimationFrame(() => {
      gaugeFill.style.transition = "";
      requestAnimationFrame(() => {
        gaugeFill.style.strokeDashoffset = String(offset);
      });
    });
  }

  function showError(message) {
    errorCopy.textContent = message;
    showState(stateError);
  }

  function resetToIdle() {
    showState(stateIdle);
  }

  resetBtn.addEventListener("click", resetToIdle);
  errorRetryBtn.addEventListener("click", resetToIdle);

  /* ------------------------------------------------
     Submit handling
  ------------------------------------------------ */
  function setLoadingButton(isLoading) {
    submitBtn.disabled = isLoading;
    submitBtn.classList.toggle("loading", isLoading);
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();

    const payload = collectPayload();
    const { valid, firstInvalid } = validateAll(payload);

    if (!valid) {
      if (firstInvalid === "stress_level") {
        stressGroup.scrollIntoView({ behavior: "smooth", block: "center" });
      } else {
        const el = form.elements[firstInvalid];
        if (el) el.focus({ preventScroll: false });
      }
      return;
    }

    setLoadingButton(true);
    showState(stateLoading);

    try {
      const response = await fetch(PREDICT_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (response.status === 422) {
        const errBody = await response.json().catch(() => null);
        const mapped = errBody && applyServerValidationErrors(errBody.detail);
        showError(
          mapped
            ? "The server rejected some values — check the highlighted fields."
            : "The server rejected this submission."
        );
        return;
      }

      if (!response.ok) {
        let detail = "";
        try {
          const errBody = await response.json();
          detail = errBody.detail
            ? ` (${typeof errBody.detail === "string" ? errBody.detail : "server error"})`
            : "";
        } catch (_) {
          /* ignore */
        }
        showError(`Something went wrong on the server${detail}. Please try again.`);
        return;
      }

      const data = await response.json();
      if (typeof data.predicted_mental_health_score !== "number") {
        showError("Unexpected response from the server.");
        return;
      }
      showResult(data.predicted_mental_health_score);
    } catch (err) {
      showError("Couldn't reach the API. Is it running at " + API_BASE + " ?");
    } finally {
      setLoadingButton(false);
    }
  });
})();
