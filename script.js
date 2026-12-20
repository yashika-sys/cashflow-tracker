
const $ = (id) => document.getElementById(id);

const STORAGE_KEY = "cashflow_app_v2";

function localMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function emptyData() {
  return {
    salary: {},
    months: {},
    recurring: [],
    goals: [],
    searchHistory: [],
    theme: "light",
  };
}

function loadData() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved || typeof saved !== "object") return emptyData();

    return {
      ...emptyData(),
      ...saved,
      salary: saved.salary || {},
      months: saved.months || {},
      recurring: saved.recurring || [],
      goals: saved.goals || [],
      searchHistory: saved.searchHistory || []
    };
  } catch {
    return emptyData();
  }
}

let data = loadData();
let currentMonth = localMonth();
let expenseChart = null;
let searchTimer = null;

function saveData() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

function monthData(month = currentMonth) {
  if (!data.months[month]) {
    data.months[month] = { expenses: [] };
  }
  return data.months[month];
}

function getSalary(month = currentMonth) {
  return Number(data.salary[month]) || 0;
}

function getExpenses(month = currentMonth) {
  return monthData(month).expenses;
}

function totalExpenses(month = currentMonth) {
  return getExpenses(month).reduce((sum, item) => sum + Number(item.amount), 0);
}

function money(value) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2
  }).format(value);
}

function monthName(month) {
  const [year, number] = month.split("-");
  return new Date(Number(year), Number(number) - 1, 1)
    .toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

// CREATE RECURRING EXPENSES FOR A MONTH

function generateRecurringExpenses(month) {
  const expenses = getExpenses(month);
  let changed = false;

  data.recurring.forEach((rule) => {
    const started = month >= rule.startMonth;
    const notStopped = !rule.stopAfter || month <= rule.stopAfter;

    if (!started || !notStopped) return;

    const alreadyExists = expenses.some(
      (expense) => expense.recurringId === rule.id
    );

    if (!alreadyExists) {
      expenses.push({
        id: makeId(),
        recurringId: rule.id,
        name: rule.name,
        amount: rule.amount,
        category: rule.category,
        date: month + "-01",
        recurring: true
      });
      changed = true;
    }
  });

  if (changed) saveData();
}



// THEME

function applyTheme() {
  document.body.classList.toggle("dark-mode", data.theme === "dark");
  $("themeToggle").textContent = data.theme === "dark" ? "☀️" : "🌙";
}

$("themeToggle").addEventListener("click", () => {
  data.theme = data.theme === "dark" ? "light" : "dark";
  saveData();
  applyTheme();
});

// MONTH PICKER

$("monthPicker").value = currentMonth;

$("monthPicker").addEventListener("change", (event) => {
  if (!event.target.value) return;

  currentMonth = event.target.value;
  generateRecurringExpenses(currentMonth);
  updateDashboard();
});

// SALARY FORM

$("salaryForm").addEventListener("submit", (event) => {
  event.preventDefault();

  const value = Number($("salaryInput").value);

  if (!Number.isFinite(value) || value <= 0) {
    alert("Enter a valid positive salary.");
    return;
  }

  data.salary[currentMonth] = value;
  saveData();
  updateDashboard();
  event.target.reset();
});

// EXPENSE FORM

$("expenseForm").addEventListener("submit", async(event) => {
  event.preventDefault();

  const name = $("expenseName").value.trim();
  const amount = Number($("expenseAmount").value);
  const category = $("expenseCategory").value;
  const recurring = $("recurringExpense").checked;

  if (!name) {
    alert("Please enter an expense name.");
    return;
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    alert("Enter a valid positive expense amount.");
    return;
  }

  const expense = {
    id: makeId(),
    name,
    amount,
    category,
    date: new Date().toISOString().slice(0, 10),
    recurring: false
  };

  if (recurring) {
    const rule = {
      id: makeId(),
      name,
      amount,
      category,
      startMonth: currentMonth,
      stopAfter: null
    };

    data.recurring.push(rule);
    expense.recurringId = rule.id;
    expense.recurring = true;
  }

  try {
  const response = await fetch("http://localhost:5000/api/expenses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      name: expense.name,
      amount: expense.amount,
      category: expense.category,
      date: expense.date,
      recurring: expense.recurring
    })
  });

  if (!response.ok) {
    throw new Error("Failed to save expense");
  }

  const savedExpense = await response.json();
  expense.mongoId = savedExpense._id;

  getExpenses().push(expense);

} catch (error) {
  alert("Could not save expense to database. Please try again.");
  console.error(error);
  return;
}

  saveData();
  updateDashboard();
  event.target.reset();
});

// DELETE EXPENSE

async function deleteExpense(id) {
  const expenses = getExpenses();
  const expense = expenses.find((item) => item.id === id);

  if (!expense) return;

  // Delete from MongoDB if MongoDB ID exists
  if (expense.mongoId) {
    try {
      const response = await fetch(
        `http://localhost:5000/api/expenses/${expense.mongoId}`,
        {
          method: "DELETE"
        }
      );

      if (!response.ok) {
        throw new Error("Database delete failed");
      }

    } catch (error) {
      alert("Could not delete expense from database.");
      console.error(error);
      return;
    }
  }

  if (expense.recurringId) {
    const rule = data.recurring.find(
      (item) => item.id === expense.recurringId
    );

    if (rule) {
      const [year, month] = currentMonth.split("-").map(Number);
      const previousDate = new Date(year, month - 2, 1);

      rule.stopAfter =
        `${previousDate.getFullYear()}-${String(previousDate.getMonth() + 1).padStart(2, "0")}`;

      Object.keys(data.months).forEach((monthKey) => {
        if (monthKey >= currentMonth) {
          data.months[monthKey].expenses =
            data.months[monthKey].expenses.filter(
              (item) => item.recurringId !== rule.id
            );
        }
      });
    }
  } else {
    data.months[currentMonth].expenses =
      expenses.filter((item) => item.id !== id);
  }

  saveData();
  updateDashboard();
}

      

// RENDER TRANSACTIONS

function categoryIcon(category) {
  const icons = {
    Food: "🍔",
    Travel: "🚕",
    Shopping: "🛍️",
    Bills: "🧾",
    Education: "📚",
    Health: "❤️",
    Other: "📦"
  };

  return icons[category] || "📦";
}

function renderExpenses() {
  const list = $("expenseList");
  const query = $("searchInput").value.trim().toLowerCase();
  const category = $("categoryFilter").value;

  const filtered = [...getExpenses()]
    .filter((item) => {
      const matchesText =
        item.name.toLowerCase().includes(query) ||
        item.category.toLowerCase().includes(query);

      const matchesCategory =
        category === "All" || item.category === category;

      return matchesText && matchesCategory;
    })
    .reverse();

  list.replaceChildren();

  if (filtered.length === 0) {
    const message = document.createElement("p");
    message.className = "empty-message";
    message.textContent = "No matching transactions found.";
    list.appendChild(message);
    return;
  }

  filtered.forEach((expense) => {
    const item = document.createElement("div");
    item.className = "expense-item";

    const info = document.createElement("div");
    info.className = "expense-info";

    const icon = document.createElement("div");
    icon.className = "expense-icon";
    icon.textContent = categoryIcon(expense.category);

    const details = document.createElement("div");
    details.className = "expense-details";

    const name = document.createElement("h3");
    name.textContent = expense.name;

    const description = document.createElement("p");
    description.textContent =
      expense.category + (expense.recurring ? " · Monthly recurring" : "");

    details.append(name, description);
    info.append(icon, details);

    const right = document.createElement("div");
    right.className = "expense-right";

    const amount = document.createElement("span");
    amount.className = "expense-amount";
    amount.textContent = "-" + money(expense.amount);

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete-btn";
    remove.textContent = "×";
    remove.title = expense.recurring
      ? "Delete and stop future months"
      : "Delete expense";

    remove.addEventListener("click", () => {
      const message = expense.recurring
        ? "Delete this expense and stop it from future months? Previous monthly records will remain."
        : "Delete this expense?";

      if (confirm(message)) deleteExpense(expense.id);
    });

    right.append(amount, remove);
    item.append(info, right);
    list.appendChild(item);
  });
}

// SEARCH AND SEARCH HISTORY

function renderSearchHistory() {
  const container = $("searchHistory");
  container.replaceChildren();

  data.searchHistory.slice(0, 5).forEach((term) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "history-chip";
    button.textContent = "↺ " + term;

    button.addEventListener("click", () => {
      $("searchInput").value = term;
      renderExpenses();
    });

    container.appendChild(button);
  });
}

$("searchInput").addEventListener("input", () => {
  renderExpenses();

  clearTimeout(searchTimer);

  const term = $("searchInput").value.trim();
  if (term.length < 2) return;

  searchTimer = setTimeout(() => {
    data.searchHistory = [
      term,
      ...data.searchHistory.filter((item) => item !== term)
    ].slice(0, 5);

    saveData();
    renderSearchHistory();
  }, 600);
});

$("categoryFilter").addEventListener("change", renderExpenses);

// MONTHLY CHART

function updateChart() {
  if (typeof Chart === "undefined") return;

  const expenses = getExpenses();
  const salary = getSalary();
  const remaining = Math.max(salary - totalExpenses(), 0);

  const categories = {};

  expenses.forEach((item) => {
    categories[item.category] =
      (categories[item.category] || 0) + item.amount;
  });

  const labels = Object.keys(categories);
  const values = Object.values(categories);

  if (salary > 0) {
    labels.push("Remaining");
    values.push(remaining);
  }

  if (labels.length === 0) {
    labels.push("No expenses");
    values.push(1);
  }

  if (expenseChart) expenseChart.destroy();

  expenseChart = new Chart($("expenseChart"), {
    type: "doughnut",
    data: {
      labels,
      datasets: [{
        data: values,
        backgroundColor: [
          "#7655e8", "#20a779", "#f2a65a",
          "#e76f91", "#4d9de0", "#9c89b8",
          "#a5a5a5", "#c9baff"
        ],
        borderWidth: 2,
        borderColor: getComputedStyle(document.body)
          .getPropertyValue("--surface").trim() || "#ffffff",
        hoverOffset: 7
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "66%",
      plugins: {
        legend: {
          position: "bottom",
          labels: {
            color: getComputedStyle(document.body)
              .getPropertyValue("--text").trim(),
            padding: 15,
            usePointStyle: true,
            font: { size: 10 }
          }
        },
        tooltip: {
          callbacks: {
            label: (context) =>
              context.label + ": " + money(context.raw)
          }
        }
      }
    }
  });
}

// SAVINGS GOALS

$("goalForm").addEventListener("submit", (event) => {
  event.preventDefault();

  const name = $("goalName").value.trim();
  const target = Number($("goalTarget").value);
  const saved = Number($("goalSaved").value);

  if (!name || !Number.isFinite(target) || target <= 0 ||
      !Number.isFinite(saved) || saved < 0 || saved > target) {
    alert("Enter a valid goal and savings amount. Saved amount cannot exceed the target.");
    return;
  }

  data.goals.push({
    id: makeId(),
    name,
    target,
    saved
  });

  saveData();
  renderGoals();
  event.target.reset();
  $("goalSaved").value = 0;
});

function renderGoals() {
  const container = $("goalsList");
  container.replaceChildren();

  if (data.goals.length === 0) {
    const message = document.createElement("p");
    message.className = "empty-message";
    message.textContent = "No savings goals yet. Create your first goal!";
    container.appendChild(message);
    return;
  }

  data.goals.forEach((goal) => {
    const percentage = Math.min((goal.saved / goal.target) * 100, 100);

    const item = document.createElement("div");
    item.className = "goal-item";

    const top = document.createElement("div");
    top.className = "goal-top";

    const name = document.createElement("strong");
    name.textContent = goal.name;

    const amount = document.createElement("span");
    amount.textContent = `${money(goal.saved)} / ${money(goal.target)}`;

    top.append(name, amount);

    const track = document.createElement("div");
    track.className = "goal-progress";

    const fill = document.createElement("div");
    fill.style.width = percentage + "%";
    track.appendChild(fill);

    const controls = document.createElement("div");
    controls.className = "goal-controls";

    const add = document.createElement("button");
    add.type = "button";
    add.textContent = "Add savings";

    add.addEventListener("click", () => {
      const remaining = goal.target - goal.saved;
      const input = prompt("How much did you save?");

      if (input === null) return;

      const amountToAdd = Number(input);

      if (!Number.isFinite(amountToAdd) || amountToAdd <= 0) {
        alert("Enter a valid positive amount.");
        return;
      }

      goal.saved = Math.min(goal.target, goal.saved + amountToAdd);
      saveData();
      renderGoals();
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Delete goal";

    remove.addEventListener("click", () => {
      if (confirm("Delete this savings goal?")) {
        data.goals = data.goals.filter((item) => item.id !== goal.id);
        saveData();
        renderGoals();
      }
    });

    controls.append(add, remove);
    item.append(top, track, controls);
    container.appendChild(item);
  });
}

// MONTHLY DASHBOARD UPDATE

function updateDashboard() {
  const salary = getSalary();
  const spent = totalExpenses();
  const balance = salary - spent;
  const percentage = salary > 0 ? (spent / salary) * 100 : 0;

  $("salaryDisplay").textContent = money(salary);
  $("expenseDisplay").textContent = money(spent);
  $("balanceDisplay").textContent = money(balance);
  $("salaryInput").value = salary || "";

  $("usagePercent").textContent = percentage.toFixed(1) + "%";
  $("usageBar").style.width = Math.min(percentage, 100) + "%";

  if (salary === 0) {
    $("usageText").textContent = "Set your salary to view monthly progress.";
    $("moneyInsight").textContent = "Start by adding your monthly salary.";
  } else {
    $("usageText").textContent =
      `You've spent ${money(spent)} from your ${money(salary)} salary.`;

    $("moneyInsight").textContent =
      balance < 0
        ? `You exceeded your salary by ${money(Math.abs(balance))}. Review your expenses.`
        : `You still have ${money(balance)} available this month.`;
  }

 const alertBox = $("alertBox");
const warning = $("lowBalanceWarning");
const balanceCard = document.querySelector(".balance-card");

if (salary > 0 && balance < salary * 0.10) {
  warning.classList.remove("hidden");

  alertBox.classList.add("hidden");
  balanceCard.classList.add("low-balance");
} else {
  warning.classList.add("hidden");

  alertBox.classList.add("hidden");
  balanceCard.classList.remove("low-balance");
}

  renderExpenses();
  renderSearchHistory();
  updateChart();
}

// CSV DOWNLOAD

$("downloadCSV").addEventListener("click", () => {
  const rows = [
    ["Month", currentMonth],
    ["Monthly Salary", getSalary()],
    ["Total Expenses", totalExpenses()],
    ["Remaining Balance", getSalary() - totalExpenses()],
    [],
    ["Expense", "Category", "Amount", "Date", "Recurring"]
  ];

  getExpenses().forEach((item) => {
    rows.push([
      item.name,
      item.category,
      item.amount,
      item.date,
      item.recurring ? "Yes" : "No"
    ]);
  });

  const csv = rows.map((row) =>
    row.map((cell) => {
      const value = String(cell ?? "").replace(/"/g, '""');
      return `"${value}"`;
    }).join(",")
  ).join("\n");

  downloadFile(
    "\uFEFF" + csv,
    `CashFlow-${currentMonth}.csv`,
    "text/csv;charset=utf-8;"
  );
});

// PDF DOWNLOAD

$("downloadPDF").addEventListener("click", () => {
  if (!window.jspdf) {
    alert("PDF library could not load. Check your internet connection.");
    return;
  }

  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF();

  let y = 20;

  pdf.setFontSize(22);
  pdf.setTextColor(100, 65, 210);
  pdf.text("CashFlow Monthly Report", 15, y);

  y += 13;
  pdf.setFontSize(12);
  pdf.setTextColor(70, 70, 70);
  pdf.text("Month: " + monthName(currentMonth), 15, y);

  y += 12;
  pdf.text("Monthly salary: " + money(getSalary()), 15, y);
  y += 9;
  pdf.text("Total expenses: " + money(totalExpenses()), 15, y);
  y += 9;
  pdf.text("Remaining balance: " +
    money(getSalary() - totalExpenses()), 15, y);

  y += 16;
  pdf.setFontSize(13);
  pdf.text("Transactions", 15, y);

  y += 10;
  pdf.setFontSize(10);

  getExpenses().forEach((item, index) => {
    if (y > 275) {
      pdf.addPage();
      y = 20;
    }

    const line =
      `${index + 1}. ${item.name} | ${item.category} | ${money(item.amount)}`;

    pdf.text(line.slice(0, 100), 15, y);
    y += 8;
  });

  pdf.save(`CashFlow-${currentMonth}.pdf`);
});

function downloadFile(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = filename;
  link.click();

  URL.revokeObjectURL(url);
}

// CURRENCY CONVERSION USING FRANKFURTER API


$("convertButton").addEventListener("click", async () => {
  const amount = Number($("convertAmount").value);
  const currency = $("targetCurrency").value;
  const result = $("conversionResult");

  if (!Number.isFinite(amount) || amount <= 0) {
    result.textContent = "Enter a valid amount.";
    return;
  }

  result.textContent = "Converting...";

  try {
    const url =
      `https://api.frankfurter.dev/v1/latest?amount=${amount}&base=INR&symbols=${currency}`;

    const response = await fetch(url);

    if (!response.ok) {
      throw new Error("API request failed");
    }

    const dataResult = await response.json();
    const converted = dataResult.rates[currency];

    if (converted === undefined) {
      throw new Error("Currency not available");
    }

    result.textContent =
      `₹${amount.toLocaleString("en-IN")} = ${converted.toLocaleString("en-IN", {
        maximumFractionDigits: 2
      })} ${currency}`;

  } catch (error) {
    console.error("Currency conversion error:", error);

    result.textContent =
      "Conversion failed. Please try again later.";
  }
});


// PROFILE

$("profileButton").addEventListener("click", () => {
  $("profilePanel").classList.toggle("hidden");
  $("profilePanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
});

$("closeProfile").addEventListener("click", () => {
  $("profilePanel").classList.add("hidden");
});

$("clearData").addEventListener("click", () => {
  const confirmed = confirm(
    "This will permanently clear all CashFlow data saved in this browser. Continue?"
  );

  if (!confirmed) return;

  localStorage.removeItem(STORAGE_KEY);
  location.reload();
});

// LOAD EXPENSES FROM MONGODB

async function loadMongoExpenses() {
  try {
    const response = await fetch("http://localhost:5000/api/expenses");

    if (!response.ok) {
      throw new Error("Failed to fetch expenses");
    }

    const mongoExpenses = await response.json();

    mongoExpenses.forEach((item) => {
      const month = item.date.slice(0, 7);

      if (!data.months[month]) {
        data.months[month] = { expenses: [] };
      }

      const alreadyExists = data.months[month].expenses.some(
        (expense) => expense.mongoId === item._id
      );

      if (!alreadyExists) {
        data.months[month].expenses.push({
          id: makeId(),
          mongoId: item._id,
          name: item.name,
          amount: item.amount,
          category: item.category || "Other",
          date: item.date.slice(0, 10),
          recurring: item.recurring || false
        });
      }
    });

    saveData();
    updateDashboard();

  } catch (error) {
    console.error("MongoDB fetch error:", error);
  }
}

// INITIALIZE

generateRecurringExpenses(currentMonth);
applyTheme();
renderGoals();
renderSearchHistory();
updateDashboard();
loadMongoExpenses();
// PROFILE DROPDOWN MENU

const profileMenu = $("profileMenu");
const profileButton = $("profileButton");

profileButton.addEventListener("click", (event) => {
  event.stopPropagation();

  profileMenu.classList.toggle("hidden");

  profileButton.setAttribute(
    "aria-expanded",
    String(!profileMenu.classList.contains("hidden"))
  );
});

profileMenu.addEventListener("click", (event) => {
  event.stopPropagation();

  const button = event.target.closest("[data-action]");
  if (!button) return;

  const action = button.dataset.action;

  profileMenu.classList.add("hidden");
  profileButton.setAttribute("aria-expanded", "false");

  switch (action) {
    case "profile":
      $("profilePanel").classList.remove("hidden");
      $("profilePanel").scrollIntoView({ behavior: "smooth" });
      break;

    

    case "history":
      $("transactions").scrollIntoView({ behavior: "smooth" });
      break;

    case "theme":
      $("themeToggle").click();
      break;

   

    case "reports":
      $("downloadCSV").click();
      break;

    case "help":
      alert("Welcome to CashFlow Support! Your financial records are saved in this browser.");
      break;

    case "clear":
      $("clearData").click();
      break;
  }
});

// Close menu when clicking outside
document.addEventListener("click", () => {
  profileMenu.classList.add("hidden");
  profileButton.setAttribute("aria-expanded", "false");
});