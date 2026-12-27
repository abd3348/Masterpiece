# Campus Mate

**A place to live. A place to belong.**

Campus Mate is a smart housing platform for life in Jordan. It brings three services together in one place: **apartment and student-housing rentals**, **roommate matching**, and **partial rentals** (renting out a spare room). It is built for students, young employees, interns and expatriates, or anyone moving to a new city.

![.NET 10](https://img.shields.io/badge/.NET-10-512BD4)
![ASP.NET Core MVC](https://img.shields.io/badge/ASP.NET_Core-MVC-173D36)
![EF Core 10](https://img.shields.io/badge/EF_Core-10-DFA375)
![SQL Server](https://img.shields.io/badge/SQL_Server-MasterDB-CC2927)

---

## Project links

| | Link |
| --- | --- |
| 🧩 **Wireframes (Figma)** | [Campus Mate — Wireframes](https://www.figma.com/design/ih8FDExi1Tuw758k9E5kKw/Campus-Mate-%E2%80%94-Wireframes) |
| 🎨 **Mockup / UI design (Figma)** | [Campus Mate — Design](https://www.figma.com/design/IR0uIoDe9WrSUyb7MlR8al/Campus-Mate-%E2%80%94-Design) |
| 📊 **Presentation** | [View as PDF](CampusMate_Presentation.pdf) · [Google Slides](https://docs.google.com/presentation/d/1Vp82cWAGtTvwR85q16ficHOhnQH2uJzH/edit) · [PowerPoint file](CampusMate_Presentation.pptx) |
| 📄 **Project documentation** | [View as PDF](Campus_Mate_Project_Documentation_2026-12-13.pdf) · [Google Docs](https://docs.google.com/document/d/1EHCzZ4Pd_hgjwVPhYK8UVwYpcRqvj_Iz/edit) · [Word file](Campus_Mate_Project_Documentation_2026-12-13.docx) |
| 💻 **Source code (GitHub)** | [github.com/abd3348/Masterpiece](https://github.com/abd3348/Masterpiece) |

---

## Screenshots

| Landing page | Tenant dashboard |
| --- | --- |
| ![Landing page](final%20project/Figma/imports/reference/guest-home.png) | ![Tenant dashboard](final%20project/Figma/imports/reference/tenant-home.png) |
| **Rental agreement** | **Active rental** |
| ![Rental agreement](final%20project/Figma/imports/reference/agreement.png) | ![Active rental](final%20project/Figma/imports/reference/active-rental.png) |

---

## The problem

- **Scattered search:** listings are spread across social-media groups, with unclear prices and condition.
- **Full rent is expensive:** many students cannot afford a whole apartment on their own.
- **Unknown roommates:** it is hard to find someone who fits your budget, routine and lifestyle.
- **Low trust:** there is no listing review and no record of the home's condition at move-in.

## Objectives

1. Bring housing listings, requests and agreements for life in Jordan onto one platform.
2. Lower the cost of living through roommate matching and partial room rentals.
3. Build trust with admin listing review, inspections and condition reports.
4. Give tenants, landlords and administrators each a clear dashboard.
5. Keep money direct: rent and deposit go straight from tenant to landlord.

---

## Features

### 1. Apartment & housing rentals
- Search and filter by area, budget and housing type, with every property pinned on a map.
- Save favorites, send a rental request with dates, duration and an intro message.
- Rent negotiation between landlord and tenant.
- Inspection, signed agreement, then key handover.

### 2. Roommate matching
- Roommate profile with preferences: budget, smoking, tidiness, quiet hours and sleep routine.
- A compatibility score with clear reasons for each suggestion.
- Favorites, messages and video meetings (Jitsi) before deciding.
- A **48-hour invitation** linked to a property and dates. Once the roommate accepts, the landlord receives **one request in both names**.

### 3. Partial rentals
- A tenant with an active rental offers a spare room (room number, start and end dates, price).
- The offer is screened, published after a small fee, and appears under **Partial offers**.
- A newcomer sends a partial request and is accepted.
- The system blocks overlapping dates for the same room, and an offer is only live while the original rental is active.

### Trust & safety
- **Listing review:** admins approve a listing, request changes or suspend it before it appears in search.
- **Inspections & condition reports:** the home's condition is documented with photos at move-in.
- **Reports & suspensions:** every report closes with a recorded outcome, and each suspension has a reason and a duration.
- **Face login (development only):** local OpenCV YuNet + SFace models, with the face template stored encrypted.
- **Versioned terms:** every approval is tied to the exact version of the terms the person saw.
- **Role-based access**, CSRF protection, HttpOnly cookies, login rate limiting and serializable transactions.

### Smart features (local AI)
Powered by a local **Ollama** model (`gemma3:4b`). When Ollama is not running, the housing assistant falls back to built-in rules:
- Housing assistant (rent, areas, booking).
- Roommate matching and home recommendations.
- Market price advice for landlords.
- Property walkthrough video analysis (frames extracted with ffmpeg).
- Listing risk screening and fee-campaign suggestions for admins.

### User roles

| Tenant | Landlord | Administrator |
| --- | --- | --- |
| Search, favorites, housing preferences | Add a property with photos, video and map | Review listings and decisions |
| Rental and roommate requests | Review requests and negotiate | Reports and account suspensions |
| Partial rentals and agreements | Bookings and condition reports | Platform statistics |
| Condition reports and messages | Market advice for the portfolio | Discount campaigns on fees |

### Rental journey

```mermaid
flowchart LR
    A[Rental request] --> B[Landlord approval]
    B --> C[Inspection]
    C --> D[Each party signs]
    D --> E[Confirmed, awaiting keys]
    E --> F[Active rental + condition report]
```

After confirmation, any change goes through an **amendment request** that the landlord and every affected tenant must approve. The current agreement stays in force until then.

---

## Business model

| Block | Campus Mate |
| --- | --- |
| **Customer segments** | University students, young employees & interns, expatriates, landlords, tenants with a spare room |
| **Value propositions** | Reviewed homes in one place, compatible roommates, cheaper living with partial rentals, no fee for tenants; landlords reach students directly |
| **Channels** | Bilingual web app (Arabic / English), in-app notifications, meetings, campus & social media |
| **Customer relationships** | Self-service dashboards, AI housing assistant, admin support, reviews & reports |
| **Revenue streams** | **JD 20** per property listing · **JD 5** per partial room offer · **JD 0** for tenants |
| **Key resources** | Web platform, SQL Server database, AI & face-login models, users & listings |
| **Key activities** | Listing review, roommate matching, rental workflow, platform development |
| **Key partners** | Landlords, universities in Amman, Stripe, JoPACC (CliQ), open-source AI |
| **Cost structure** | Hosting & SQL Server, development & maintenance, payment fees, marketing, moderation & support |

Rent and deposit are paid **directly** between landlord and tenant, so the platform never holds rent money. Posting fees are paid with **Stripe** (card) or **CliQ via JoPACC**. Both currently run in **test / Sandbox mode**, and admins can run discount campaigns on fees.

---

## Tech stack

| Layer | Technologies |
| --- | --- |
| Backend | ASP.NET Core MVC (.NET 10), C#, EF Core 10 |
| Database | SQL Server (`MasterDB`), EF Core migrations |
| Frontend | Razor views, HTML, CSS, JavaScript, Arabic / English (i18n), light & dark mode |
| AI | Ollama (`gemma3:4b`), ffmpeg for video frames |
| Face login | Python worker with OpenCV, ONNX models (YuNet, SFace) |
| Payments | Stripe.net (test mode), JoPACC CliQ (Sandbox) |
| Meetings | Jitsi video calls |
| Tests | Node.js test runner, Playwright browser tests |

## Architecture

```mermaid
flowchart LR
    Client["Browser<br/>Razor views + JS"] <--> MVC["ASP.NET Core MVC<br/>9 controllers"]
    MVC <--> Services["Services layer<br/>Listings, Rentals, Community,<br/>Partial, Billing, Moderation, AI"]
    Services <--> EF["EF Core"] <--> DB[("SQL Server<br/>MasterDB")]
    Services --> Ollama["Ollama (local LLM)"]
    Services --> Face["Face worker<br/>Python + OpenCV"]
    Services --> Stripe["Stripe (test)"]
    Services --> CliQ["JoPACC CliQ (Sandbox)"]
```

## Database

**29 application tables · 287 columns · 53 foreign keys · 11 EF Core migrations**, verified on the live `MasterDB`. The database also contains 2 system tables, `__EFMigrationsHistory` and `sysdiagrams`, which are not part of the data model.

| Area | Tables |
| --- | --- |
| Users & access (4) | Users, FaceCredentials, Notifications, Activity |
| Listings (5) | Properties, PropertyMedia, Media, Favorites, Reviews |
| Rentals (8) | RentalRequests, Rentals, RentNegotiations, RentalAmendments, Inspections, ConditionReports, PartialOffers, PartialRequests |
| Community (5) | RoommateProfiles, RoommateFavorites, RoommateContacts, Meetings, Preferences |
| Billing (5) | ListingFees, FeeCampaigns, StripeCheckoutAttempts, JoPaccAttempts, PaymentEvents |
| Moderation (2) | Reports, ModerationHistory |

- Interactive database documentation: [docs/database/database.html](final%20project/docs/database/database.html)
- Schema script for reference: [database/MasterDB-current-schema.sql](final%20project/database/MasterDB-current-schema.sql)
- Migrations guide: [docs/DATABASE_MIGRATIONS.md](final%20project/docs/DATABASE_MIGRATIONS.md)

---

## Project structure

```text
backend/
  Controllers/        Site routes and JSON API (9 controllers)
  Models/             One entity per database table (29)
  ViewModels/         Data for Razor screens
  Views/              40 Razor pages + shared layout
  Services/           Business rules: accounts, listings, rentals, community, billing, AI
  Data/               AppDbContext, entity configurations, development seeder
  Migrations/         EF Core migrations and snapshot
  Infrastructure/     Face engine, Python face worker, request infrastructure
  wwwroot/            CSS, JavaScript and images (single source)
  App_Data/           Face models; uploads and keys (git-ignored)
html/                 HTML sources used to generate the Razor views
database/             SQL reference scripts
docs/                 Project documentation
tests/                API, integration and browser tests
tools/                Build scripts (pages, Razor views, seed data)
Figma/                Figma capture plugin and reference screenshots
```

---

## Getting started

### Prerequisites
- [.NET SDK 10](https://dotnet.microsoft.com/)
- SQL Server (local instance, Windows authentication by default)
- Node.js (for the tests and build tools)
- *Optional:* [Ollama](https://ollama.com/) with the `gemma3:4b` model for the AI features
- *Optional:* Python for face login, Stripe CLI for test payments

### 1. Clone

```powershell
git clone https://github.com/abd3348/Masterpiece.git
cd "Masterpiece/final project"
```

### 2. Configure the database

The default connection string in `backend/appsettings.json` is:

```text
Server=.;Database=MasterDB;Integrated Security=True;Encrypt=True;TrustServerCertificate=True
```

To use another server without saving a password in the code:

```powershell
$env:ConnectionStrings__CampusMate = 'your connection string'
```

Create or update the database with EF Core migrations:

```powershell
dotnet ef database update --project backend/CampusMate.csproj
```

### 3. Run

```powershell
dotnet run --project backend/CampusMate.csproj --launch-profile CampusMate
```

Then open **http://localhost:5080**. You can also open `CampusMate.slnx` in Visual Studio, or run `Start-CampusMate.ps1`.

### 4. Optional services

```powershell
ollama pull gemma3:4b
```

```powershell
python -m pip install --target backend/App_Data/face-python -r backend/Infrastructure/face-requirements.txt
```

- Stripe test keys and webhook: [docs/STRIPE_SETUP.md](final%20project/docs/STRIPE_SETUP.md)
- Stripe and CliQ test payments: [docs/PAYMENT_METHODS.md](final%20project/docs/PAYMENT_METHODS.md)

### Development accounts

In Development, demo data is added only when the `Users` table is empty. All demo accounts use the password `Campus123`.

| Role | Email |
| --- | --- |
| Tenant | tenant@campus.test |
| Second tenant | tenant2@campus.test |
| Landlord | owner@campus.test |
| Administrator | admin@campus.test |
| Roommates | ahmad@campus.test · yazan@campus.test · mahmoud@campus.test |

> These are development accounts only. Production does not create them.

---

## Tests

Start the application first, then run:

```powershell
dotnet build backend/CampusMate.csproj
node --test tests/api.test.cjs tests/http.test.cjs tests/structure.test.cjs tests/rental-ui.test.cjs
node tests/backend-integration.cjs
node tests/backend-browser.cjs
```

Integration tests use the real SQL database and create their own test accounts and records. They never reset the database. Browser tests need Chrome and Playwright.

---

## Documentation

- [Backend: running, services and accounts](final%20project/backend/README.md)
- [Shared rental workflow and admin review](final%20project/docs/SHARED_RENTAL_WORKFLOW.md)
- [Database migrations](final%20project/docs/DATABASE_MIGRATIONS.md)
- [Payment methods (Stripe & CliQ)](final%20project/docs/PAYMENT_METHODS.md)
- [Project structure](final%20project/docs/PROJECT_STRUCTURE.md)
- [MVC refactor and test results](final%20project/docs/MVC_REFACTOR.md)
- [Functional test audit](final%20project/docs/TEST_AUDIT_2026-11-06.md)

## Current limitations

- This is a local development version. Public hosting needs HTTPS, a trusted SQL certificate and disabled demo accounts.
- Stripe and CliQ run in **test / Sandbox mode** only; no real money is transferred.
- Face login is an experimental feature, enabled in Development only.

---

## Future work

- Live payments (move Stripe and CliQ to production)
- Mobile app for tenants and landlords
- Student and landlord identity verification
- Real-time chat and push notifications
- Expansion beyond Amman to other universities in Jordan

---

**Campus Mate** · Graduation Project 2026 · Amman, Jordan · by [abd3348](https://github.com/abd3348)
