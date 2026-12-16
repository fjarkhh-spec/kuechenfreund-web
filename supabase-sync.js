(() => {
  const config = window.SUPABASE_CONFIG;

  if (!config?.url || !config?.publishableKey || !window.supabase?.createClient) {
    console.error("Supabase-Konfiguration oder Bibliothek nicht geladen.");
    return;
  }

  const client = window.supabase.createClient(
    config.url,
    config.publishableKey
  );

  const RECIPE_KEY = "kuechenfreund_recipes_v2";
  const SHOPPING_KEY = "kuechenfreund_shopping_v2";

  let currentUser = null;
  let loginOverlay;
  let loginMessage;
  let saveQueue = Promise.resolve();

  function createLoginOverlay() {
    loginOverlay = document.createElement("div");
    loginOverlay.style.cssText = [
      "position:fixed",
      "inset:0",
      "z-index:9999",
      "display:flex",
      "align-items:center",
      "justify-content:center",
      "padding:20px",
      "background:#FAF8F5"
    ].join(";");

    loginOverlay.innerHTML = `
      <div style="width:100%;max-width:380px;padding:28px;background:white;border:1px solid #E6DFD5;border-radius:24px;font-family:Inter,Arial,sans-serif">
        <h1 style="margin:0 0 8px;color:#2D2924">Küchenfreund</h1>
        <p style="margin:0 0 20px;color:#4A443C">Bitte melde dich an, um deine Rezepte zu öffnen.</p>
        <form id="supabase-login-form">
          <label for="supabase-email">E-Mail-Adresse</label>
          <input id="supabase-email" type="email" required autocomplete="email"
            style="box-sizing:border-box;width:100%;margin:6px 0 14px;padding:12px;border:1px solid #D4C9B9;border-radius:12px">
          <label for="supabase-password">Passwort</label>
          <input id="supabase-password" type="password" required autocomplete="current-password"
            style="box-sizing:border-box;width:100%;margin:6px 0 16px;padding:12px;border:1px solid #D4C9B9;border-radius:12px">
          <button type="submit"
            style="width:100%;padding:12px;background:#55755E;color:white;border:0;border-radius:12px;font-weight:600;cursor:pointer">
            Anmelden
          </button>
          <p id="supabase-login-message" role="status" style="margin:12px 0 0;color:#B0583F"></p>
        </form>
      </div>
    `;

    document.body.appendChild(loginOverlay);
    loginMessage = document.getElementById("supabase-login-message");

    document.getElementById("supabase-login-form").addEventListener("submit", async event => {
      event.preventDefault();
      loginMessage.textContent = "Anmeldung läuft …";

      const email = document.getElementById("supabase-email").value.trim();
      const password = document.getElementById("supabase-password").value;

      const { data, error } = await client.auth.signInWithPassword({ email, password });

      if (error) {
        loginMessage.textContent = error.message;
        return;
      }

      try {
        await startApp(data.user);
      } catch (loadError) {
        loginMessage.textContent = "Rezepte konnten nicht geladen werden: " + loadError.message;
      }
    });
  }

  async function loadRecipes() {
    const { data, error } = await client
      .from("recipes")
      .select("recipe_id, data")
      .eq("user_id", currentUser.id)
      .order("updated_at", { ascending: true });

    if (error) throw error;

    recipes = (data || []).map(row => normalizeRecipe(row.data));

    try {
      shoppingList = JSON.parse(localStorage.getItem(SHOPPING_KEY) || "[]");
    } catch {
      shoppingList = [];
    }

    localStorage.setItem(RECIPE_KEY, JSON.stringify(recipes));
  }

  async function saveSnapshot(snapshot) {
    const rows = snapshot.map(recipe => ({
      user_id: currentUser.id,
      recipe_id: String(recipe.id),
      data: recipe,
      updated_at: new Date().toISOString()
    }));

    if (rows.length) {
      const { error } = await client
        .from("recipes")
        .upsert(rows, { onConflict: "user_id,recipe_id" });

      if (error) throw error;
    }

    const { data: existing, error: readError } = await client
      .from("recipes")
      .select("recipe_id")
      .eq("user_id", currentUser.id);

    if (readError) throw readError;

    const keep = new Set(rows.map(row => row.recipe_id));
    const obsolete = (existing || [])
      .map(row => row.recipe_id)
      .filter(id => !keep.has(id));

    if (obsolete.length) {
      const { error } = await client
        .from("recipes")
        .delete()
        .eq("user_id", currentUser.id)
        .in("recipe_id", obsolete);

      if (error) throw error;
    }
  }

  window.saveRecipesToStorage = function () {
    localStorage.setItem(RECIPE_KEY, JSON.stringify(recipes));

    if (!currentUser) return;

    const snapshot = JSON.parse(JSON.stringify(recipes));
    saveQueue = saveQueue
      .catch(() => {})
      .then(() => saveSnapshot(snapshot))
      .catch(error => {
        console.error("Supabase-Speicherfehler:", error);
        if (typeof showToast === "function") {
          showToast("Cloud-Speicherung fehlgeschlagen: " + error.message, "error");
        }
      });
  };

  async function startApp(user) {
    currentUser = user;
    await loadRecipes();
    loginOverlay.style.display = "none";

    renderCategoryFilters();
    renderRecipeGrid();
    renderShoppingList();
    updateShoppingBadges();

    if (window.lucide) window.lucide.createIcons();
  }

  createLoginOverlay();

  window.onload = async function () {
    const { data, error } = await client.auth.getSession();

    if (error) {
      loginMessage.textContent = error.message;
      return;
    }

    if (data.session) {
      try {
        await startApp(data.session.user);
      } catch (loadError) {
        loginMessage.textContent = "Rezepte konnten nicht geladen werden: " + loadError.message;
      }
    }
  };
})();
