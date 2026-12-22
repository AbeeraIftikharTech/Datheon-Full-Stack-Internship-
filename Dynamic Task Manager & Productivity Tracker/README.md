# Dynamic Task Manager & Productivity Tracker (Task 2)

Zero-dependency web app. Open `index.html` in a browser — no server needed.

## Features
- Create / read / update / delete tasks (double-click a title or press Edit)
- Categories (Work, Personal, Study, Health, Other) and priority (High, Medium, Low)
- Due dates with "soon" and "overdue" highlighting
- Status per task: To Do, In Progress, On Hold, Completed (dropdown on each task)
- Filter by status and category, plus live search; stats dashboard and progress bar
- Drag-and-drop reordering (use the ⋮⋮ handle)
- Persistence via localStorage, light and dark themes

## Files
- `index.html` – structure
- `style.css` – styling, transitions, responsive layout
- `app.js` – state array, `saveToLocalStorage()`, `loadFromLocalStorage()`, CRUD, rendering
