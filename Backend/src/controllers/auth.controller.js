const authDto = require('../dto/auth.dto');
const authService = require('../services/auth.service');
const { created, successResponse } = require('../utils/response.util');

const register = async (req, res, next) => {
  try {
    const input = authDto.validateRegister(req.body);
    const user = await authService.register(input);
    return created(res, authDto.toUserResponse(user), 'Đăng ký tài khoản thành công!');
  } catch (error) {
    return next(error);
  }
};

const login = async (req, res, next) => {
  try {
    const input = authDto.validateLogin(req.body);
    const result = await authService.login(input);
    res.set('Cache-Control', 'no-store');
    return successResponse(res, authDto.toLoginResponse(result), 'Đăng nhập thành công!');
  } catch (error) {
    return next(error);
  }
};

module.exports = { register, login };
