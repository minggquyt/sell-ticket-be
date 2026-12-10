# BACKEND ARCHITECTURE RULES

## REQUIRED FLOW
```
server.js → routes (middleware) → controller (dto) → service → repository
```

## LAYER RESPONSIBILITIES

### 1. ROUTES (`src/routes/`)
- Define paths/endpoints
- Apply middlewares
- Route to controllers
- NO logic allowed

### 2. CONTROLLER (`src/controllers/`)
- Receive requests
- Use DTO for input validation
- Call service to process
- Return response to client
- NO business logic allowed

### 3. SERVICE (`src/services/`)
- Handle ALL business logic
- Call repository for DB queries
- Process business rules

### 4. REPOSITORY (`src/repositories/`)
- ONLY write database queries
- NO logic allowed
- Return raw data

### 5. DTO (`src/dto/`)
- Validate request params
- Format response data
- Remove sensitive fields (password, etc.)

### 6. MIDDLEWARE (`src/middlewares/`)
- Authentication/Authorization
- Validation
- Error handling

## CODE RULES - MANDATORY

### ⚠️ ONLY USE ARROW FUNCTIONS
```javascript
// ✅ CORRECT
const myFunction = (params) => {
  return result;
};

const asyncFunction = async (params) => {
  const data = await repository.find();
  return data;
};

// ❌ WRONG - NEVER USE
function myFunction(params) { }
class MyClass { }
```

### RESPONSE FORMAT - MANDATORY
**All API responses must follow this structure:**
```javascript
{
  success: boolean,      // true = success, false = error
  statusCode: number,    // HTTP status code (200, 201, 400, 404, 500...)
  message: string,       // Message for user
  data: object | null    // Response data (null if error)
}
```

**Use Response Helper (REQUIRED):**
```javascript
const { successResponse, errorResponse } = require('../utils/response.util');

// Success response
return successResponse(res, data, 'Success', 200);

// Error response
return errorResponse(res, 'Error occurred', 400);
```

**DO NOT create response object manually**

### NAMING CONVENTION

#### File Naming
- Routes: `resource.routes.js`
- Controllers: `resource.controller.js`
- Services: `resource.service.js`
- Repositories: `resource.repository.js`
- DTOs: `resource.dto.js`
- Middlewares: `name.middleware.js`

#### Git Branch Naming - MANDATORY
**Format:** `<type>/<short-description>`

**Branch Types:**
- `feature/` - New features
- `bugfix/` - Regular bug fixes
- `hotfix/` - Critical production bug fixes
- `refactor/` - Code refactoring without feature changes
- `docs/` - Documentation updates
- `test/` - Add or fix tests
- `chore/` - Maintenance work (update dependencies, config...)

**Naming Rules:**
- Lowercase, use hyphens `-`
- Short and descriptive
- English only
- Maximum 3-4 words

**Examples:**
```bash
# ✅ CORRECT
feature/user-authentication
feature/ticket-booking
bugfix/login-validation
hotfix/payment-error
refactor/database-connection
docs/api-documentation
test/user-service
chore/update-dependencies

# ❌ WRONG
Feature/UserAuth          # No uppercase
user-authentication       # Missing type prefix
feature/sua-loi-dang-nhap # Must be English
feature/implement-the-new-user-authentication-system  # Too long
```

#### Git Commit Message - MANDATORY

**Language:** ENGLISH ONLY

**Format:**
```
<Short title>

- Change detail 1
- Change detail 2
- Change detail 3
```

**Rules:**
- Title: Verb + short description (max 72 characters)
- Empty line between title and body
- Body: List detailed changes
- Each line starts with `-`
- Describe WHAT and WHY clearly

**Examples:**
```bash
# ✅ CORRECT
git commit -m "Add user login feature

- Create POST /api/auth/login route
- Add controller to handle login logic
- Validate email and password with DTO
- Generate JWT token after successful login
- Add unit tests for login service"

git commit -m "Fix email validation in register

- Fix regex pattern for email validation
- Add test cases for invalid emails
- Update error messages for clarity"

git commit -m "Update database connection pool config

- Increase max connections from 10 to 20
- Add connection timeout of 5 seconds
- Reason: Prevent timeout during high traffic"

# ❌ WRONG
git commit -m "update"              # Too vague
git commit -m "fix bug"             # No bug description
git commit -m "done"                # No information
git commit -m "Thêm tính năng"      # Must be English
```

**Workflow:**
```bash
# 1. Create new branch from main
git checkout main
git pull origin main
git checkout -b feature/feature-name

# 2. Work and commit
git add .
git commit -m "Commit title

- Change detail 1
- Change detail 2"

# 3. Push branch
git push origin feature/feature-name

# 4. Create Pull Request on GitHub
# 5. Merge to main after review
# 6. Delete branch after merge
git branch -d feature/feature-name
```

## VIOLATIONS = NOT ACCEPTABLE
- ❌ Use class or traditional functions
- ❌ Write business logic in controller
- ❌ Write business logic in repository
- ❌ Skip DTO validation
- ❌ Not follow the defined flow
- ❌ Create response object not following standard format
- ❌ Not use response helper
- ❌ Use Vietnamese in branch names or commit messages

