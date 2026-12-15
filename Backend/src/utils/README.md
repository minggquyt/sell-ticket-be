# Response Utility - Hướng dẫn sử dụng

## Cấu trúc Response Chuẩn

Tất cả API response phải theo format:
```javascript
{
  success: boolean,      // true = thành công, false = lỗi
  statusCode: number,    // HTTP status code
  message: string,       // Thông báo
  data: object | null    // Dữ liệu; lỗi có thể chứa code và errors
}
```

## Sử dụng trong Controller

```javascript
const { 
  successResponse, 
  errorResponse,
  created,
  badRequest,
  notFound,
  unauthorized,
  serverError
} = require('../utils/response.util');

// 1. Success response (200)
const getUsers = async (req, res, next) => {
  try {
    const users = await userService.getAll();
    return successResponse(res, users, 'Lấy danh sách thành công');
  } catch (error) {
    next(error);
  }
};

// 2. Created response (201)
const createUser = async (req, res, next) => {
  try {
    const user = await userService.create(req.body);
    return created(res, user, 'Tạo user thành công');
  } catch (error) {
    next(error);
  }
};

// 3. Bad Request (400)
const updateUser = async (req, res, next) => {
  try {
    if (!req.body.email) {
      return badRequest(res, 'Email không được để trống');
    }
    // ...
  } catch (error) {
    next(error);
  }
};

// 4. Not Found (404)
const getUserById = async (req, res, next) => {
  try {
    const user = await userService.findById(req.params.id);
    if (!user) {
      return notFound(res, 'Không tìm thấy user');
    }
    return successResponse(res, user, 'Lấy thông tin thành công');
  } catch (error) {
    next(error);
  }
};

// 5. Unauthorized (401)
const getProfile = async (req, res, next) => {
  try {
    if (!req.user) {
      return unauthorized(res, 'Vui lòng đăng nhập');
    }
    // ...
  } catch (error) {
    next(error);
  }
};
```

## Các Helper Functions

| Function | Status Code | Mô tả |
|----------|-------------|-------|
| `successResponse(res, data, message, statusCode)` | Tùy chỉnh | Response thành công |
| `created(res, data, message)` | 201 | Tạo mới thành công |
| `badRequest(res, message)` | 400 | Dữ liệu không hợp lệ |
| `unauthorized(res, message)` | 401 | Chưa xác thực |
| `forbidden(res, message)` | 403 | Không có quyền |
| `notFound(res, message)` | 404 | Không tìm thấy |
| `conflict(res, message)` | 409 | Dữ liệu trùng lặp |
| `serverError(res, message)` | 500 | Lỗi server |
| `errorResponse(res, message, statusCode, data)` | Tùy chỉnh | Response lỗi; data có thể chứa code và errors |

## DTO và Response

**DTO CHỈ làm:**
- Validate input data
- Format data trước khi trả về (loại bỏ password, etc.)

**Response Helper làm:**
- Wrap data vào format chuẩn
- Thêm success, statusCode, message

### Ví dụ kết hợp DTO + Response Helper

```javascript
const userService = require('../services/user.service');
const { CreateUserDto, UserResponseDto } = require('../dto/user.dto');
const { created, badRequest } = require('../utils/response.util');

const register = async (req, res, next) => {
  try {
    // DTO validate input
    const createUserDto = new CreateUserDto(req.body);
    
    // Service xử lý logic
    const user = await userService.createUser(createUserDto);
    
    // DTO format output (loại bỏ password)
    const userResponse = new UserResponseDto(user);
    
    // Response helper wrap vào format chuẩn
    return created(res, userResponse, 'Đăng ký thành công');
    
  } catch (error) {
    if (error.message.includes('validation')) {
      return badRequest(res, error.message);
    }
    next(error);
  }
};
```

## Lưu ý

- ✅ LUÔN dùng response helper, KHÔNG tự tạo object
- ✅ Message phải rõ ràng, dễ hiểu
- ✅ Data phải qua DTO format trước khi trả về
- ❌ KHÔNG trả password hoặc sensitive data
