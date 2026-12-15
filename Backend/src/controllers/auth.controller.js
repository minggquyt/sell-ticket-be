const authDto = require('../dto/auth.dto');
const authService = require('../services/auth.service');
const { created } = require('../utils/response.util');

const register = async (req, res, next) => {
  try {
    const input = authDto.validateRegister(req.body);
    const user = await authService.register(input);
    return created(res, authDto.toUserResponse(user), 'Đăng ký tài khoản thành công!');
  } catch (error) {
    return next(error);
  }
};

module.exports = { register };
